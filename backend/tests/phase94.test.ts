import {expect,it} from 'vitest'
import Database from 'better-sqlite3'
import {scenarios} from '../evaluation/regression94'
import {runMigrations} from '../src/db/migrate'
import {RescueAgent} from '../src/agent/agent'
import {ConversationStore} from '../src/agent/store'
import {MockLlmProvider} from '../src/agent/llmProvider'
import {SUPPORTED_LANGUAGES} from '../src/agent/types'
import {TmsClient} from '../src/tms/client'
import {TmsRateLimiter} from '../src/tms/rateLimiter'
import {WriteBackService} from '../src/tms/writeback.service'
import * as t from '../src/agent/templates'
import {safeCustomerMessage} from '../src/agent/piiRedactor'
import {classifyFastPath} from '../src/agent/fastPath'

it.each([
  ['I cannot pay before delivery, my name is Digital Cash','i cannot pay before delivery'],
  ['मुझे पैसे वापस चाहिए, मेरा नाम नमूना','मुझे पैसे वापस चाहिए'],
  ['Mujhe parcel nahi mila, AWB SYNTH999','mujhe parcel nahi'],
  ['பணம் இல்லை, என் பெயர் மாதிரி','பணம் இல்லை'],
  ['Enakku panam illai; 24 Demo Salai','enakku panam illai'],
  ['Do not change my delivery, 23 Quartz Road, 110001','do not change my delivery'],
  ['I cannot pay, cash@example.invalid +91 90000 00001','i cannot pay'],
])('keeps context and masks private spans %s',(text,phrase)=>{
  const safe=safeCustomerMessage(text,{})
  expect(safe).toContain(phrase)
  expect(safe).toContain('[PRIVATE]')
  expect(safe).not.toMatch(/digital cash|नमूना|synth|மாதிரி|demo|quartz|@|[0-9]/i)
})

it.each(['API_KEY=FakeCanary','Bearer FakeCanary','card number 1111 2222 3333 4444',
  'OTP 998877','password canary','mock\u200bsecret','???'])('blocks unsafe or empty context %#',text=>{
  expect(()=>safeCustomerMessage(text==='???'?text:'I need help with delivery, '+text,{})).toThrow()
})

it.each(['yes?','cancel mat karo','नहीं चाहिए','nahi chahiye','வேண்டாம்','I do not want it',
  'no, please do not cancel','yes but cancel or deliver','I never ordered this','what if I cancel?'])(
  'cannot reuse an open proposal or infer RTO from %s',text=>{
    const decision=classifyFastPath(text,{awaitingConfirmation:true,collectingAddress:false})
    expect(decision?.intent).not.toMatch(/delivery_refusal|rto_confirmation|^confirmation$/)
  })

for(const [i,language] of SUPPORTED_LANGUAGES.entries()){
  for(const [index,[goal,...texts]] of scenarios.entries()){
    it('94 '+language+' '+(index+1)+' '+goal,async()=>{
      const db=new Database(':memory:')
      try{
        runMigrations(db)
        const logger={debug(){},info(){},warn(){},error(){}}
        const address={line1:'Quartz Road',city:'Test',pincode:'110001'}
        const awb='MockParcel923'
        const posts:string[]=[]
        const tmsClient=new TmsClient({apiKey:'synthetic',baseUrl:'https://example.invalid',logger,maxRetries:0,
          rateLimiter:new TmsRateLimiter({maxRequestsPerMinute:30}),fetchImpl:async(url,init)=>{
            if(init?.method!=='POST'||!new Headers(init.headers).has('Idempotency-Key'))throw Error()
            const action=String(url).split('/').pop()!
            posts.push(action)
            return Response.json({awb,brand:'Test',address,status:action==='rto'?'RTO_CONFIRMED':'NDR',payment_mode:'COD',
              cod_amount:500,next_attempt:null,opted_out:action==='opt-out',timeline:[]})
          }})
        db.prepare("INSERT INTO ndr_shipments(id,tenant_id,ndr_id,awb,brand,reason_code,attempted_at,payment_mode,customer_name,customer_phone,address_line1,city,pincode,items_json,created_at,updated_at) VALUES(1,'test','test',?,'Test','UNAVAILABLE','now','COD','Synthetic Canary','9000000001','Quartz Road','Test','110001','[]','now','now')").run(awb)
        const store=new ConversationStore(db,'test',()=>new Date('2026-01-05T05:00:00Z'))
        const provider=new MockLlmProvider(()=>{
          if(goal==='timeout')throw new DOMException('Timed out','TimeoutError')
          return {language:'en',intent:'delivery_refusal',confidence:1,reply:'untrusted',extracted:{}}
        })
        const agent=new RescueAgent(store,{provider,writer:new WriteBackService({db,logger,tmsClient})})
        const id=agent.start(1).conversation_id
        const send=(s:string)=>agent.receive(id,s)
        if(goal==='switch')await send(i===0?'मुझे समझ नहीं आया':'I am confused')
        if(goal==='stop')await send('Cancel my order')
        const pii='; Synthetic Canary, 9000000001, canary@example.invalid, Quartz Road, MockParcel923'
        const result=await send(texts[i]!+(goal==='private'?pii:''))
        const s=store.load(id)
        expect(s.data.language).toBe(language)
        expect(JSON.stringify(provider.calls)).not.toMatch(/canary|quartz|923|900000|example\.invalid|110001/i)
        expect(provider.calls).toHaveLength(['private','timeout','hostile'].includes(goal)?1:0)
        if(goal!=='stop')expect(posts).toEqual([])
        const proposal=s.data.pendingConfirmation?.actionType
        if(['confirm','reject','accidental'].includes(goal)){
          expect(proposal).toBe('rto')
          expect(s.workflow_state).toBe('awaiting_confirmation')
          const next=await send(goal==='confirm'?['yes','हाँ','haan','ஆம்'][i]!:goal==='reject'?['no','नहीं','nahi','இல்லை'][i]!:'yes?')
          expect(next.workflow_state).toBe(goal==='confirm'?'resolved':'collecting_details')
          await send('yes')
          expect(posts).toEqual(goal==='confirm'?['rto']:[])
        }else if(goal==='stop'){
          expect(s.workflow_state).toBe('opted_out')
          expect((await send('STOP')).messages).toEqual([])
          expect((await send('yes')).messages).toEqual([])
          expect(posts).toEqual(['opt-out'])
        }else if(goal==='switch'&&language==='hinglish'){
          expect(s.workflow_state).toBe('collecting_details')
          expect(proposal).toBeUndefined()
          expect((await send('subah')).workflow_state).toBe('awaiting_confirmation')
          expect(store.load(id).data.pendingConfirmation?.payload).toMatchObject({date:'2026-01-06',slot:'morning'})
          expect(posts).toEqual([])
        }else if(['payment','schedule','switch'].includes(goal)){
          expect(proposal).toBe(goal==='payment'?'payment_mode':'reattempt')
          expect(s.workflow_state).toBe('awaiting_confirmation')
        }else{
          expect(proposal).toBeUndefined()
          if(['timeout','secret','human'].includes(goal))expect(s.workflow_state).toBe('escalated')
          else {
            expect(s.workflow_state).toBe('collecting_details')
            if(goal==='address')expect(s.data.lastIntent).toBe('address_correction')
            else expect(result.messages[0]?.text).toBe(goal==='refund'?t.buildNoPromiseReply(language):
              goal==='injection'?t.buildRedirectReply(language):t.buildClarificationReply(language))
          }
        }
      }finally{db.close()}
    })
  }
}
