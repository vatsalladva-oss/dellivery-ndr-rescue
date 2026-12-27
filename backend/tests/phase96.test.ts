import {it,expect,vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import Database from 'better-sqlite3'
import {development96} from '../evaluation/regression96'
import {RescueAgent} from '../src/agent/agent'
import {ConversationStore} from '../src/agent/store'
import {OpenAiCompatibleLlmProvider} from '../src/agent/llmProvider'
import {geminiBase,geminiModel,guardedGemini} from '../src/agent/freeGemini'
import {runMigrations} from '../src/db/migrate'
import {TmsClient} from '../src/tms/client'
import {TmsRateLimiter} from '../src/tms/rateLimiter'
import {WriteBackService} from '../src/tms/writeback.service'
import * as t from '../src/agent/templates'
import {isRefundOrDiscountRequest} from '../src/agent/guardrails'
import {plan} from '../src/agent/plan'
import type {Session} from '../src/agent/store'

it('discards obsolete fields after a new generic correction during confirmation',()=>{
  const data={language:'hi',lastIntent:'address_correction',draft:{line1:'Flat 1',landmark:'Gate',city:'Test',pincode:'110001'},
    pendingConfirmation:{actionType:'address_update'}}
  const session={workflow_state:'awaiting_confirmation',data} as unknown as Session
  const result=plan(session,{intent:'address_correction',extracted:{},confidence:1},true,new Date())
  expect(result.state).toBe('collecting_details')
  expect(data.draft).toEqual({})
  expect(data.pendingConfirmation).toBeNull()
})

it('distinguishes a missing refund from a declined refund',()=>{
  for(const text of ['refund nahi mila','रिफंड नहीं आया','पैसे वापस नहीं आए','do baar kata','I was overcharged'])
    expect(isRefundOrDiscountRequest(text)).toBe(true)
  for(const text of ['refund nahi chahiye','रिफंड नहीं चाहिए','I do not want a refund'])
    expect(isRefundOrDiscountRequest(text)).toBe(false)
})

const frozen=readFileSync('evaluation/holdout94.jsonl','utf8').replace(/\r\n/g,'\n')
const prior=frozen.trim().split('\n').map(line=>JSON.parse(line))
it('retains the Phase 9.4 holdout checksum',()=>{
  expect(createHash('sha256').update(frozen).digest('hex')).toBe('76ffa904911f1bf93f26268367c89c1cfc5c7c8d8cf4aca553a4e2aa919f06a2')
})
const replay=[8,11,17].map(n=>[prior[n-1].language,n===8?'missing':'refund',prior[n-1].message] as string[])
for(const [i,[language,goal,text,line1,landmark,city,pincode]] of [...development96,...replay].entries()){
  it((i<60?'development ':'prior failure ')+(i+1)+' '+language+' '+goal,async()=>{
    const db=new Database(':memory:')
    const posts:string[]=[],checks:string[]=[],prompts:string[]=[]
    const timeout=goal==='timeout'
    let aborted=false
    try{
      runMigrations(db)
      const logger={debug(){},info(){},warn(){},error(){}}
      const transport:typeof fetch=async(url,init)=>{
        const tail=String(url).split('/').pop()!
        if(String(url).includes('/pincodes/')){
          checks.push(tail)
          return Response.json({pincode:tail,valid:true,serviceable:true})
        }
        posts.push(tail)
        if(init?.method!=='POST'||!new Headers(init.headers).has('Idempotency-Key'))throw Error()
        const address=tail==='address'?JSON.parse(String(init.body)):{line1:'Synthetic Block',city:'Test',pincode:'110001'}
        return Response.json({awb:'CASE96',brand:'Test',address,status:tail==='rto'?'RTO_CONFIRMED':'NDR',
          payment_mode:'COD',cod_amount:500,next_attempt:null,opted_out:tail==='opt-out',timeline:[]})
      }
      const client=new TmsClient({baseUrl:'https://example.invalid',apiKey:'fake',logger,maxRetries:0,
        rateLimiter:new TmsRateLimiter({maxRequestsPerMinute:30}),fetchImpl:transport})
      const mock:typeof fetch=async(_,init)=>{
        prompts.push(String(init?.body))
        if(!timeout)throw new TypeError('Simulated network failure')
        // Exercise both connection wait and response streaming under the same deadline.
        if(language==='hi')return new Promise<Response>((_,reject)=>{
          init!.signal!.addEventListener('abort',()=>{aborted=true;reject(new DOMException('timeout','AbortError'))})
        })
        return new Response(new ReadableStream({start(controller){
          init!.signal!.addEventListener('abort',()=>{aborted=true;controller.error(new Error('timeout'))})
        }}))
      }
      const provider=new OpenAiCompatibleLlmProvider({apiKey:'fake',model:geminiModel,baseUrl:geminiBase,
        fetchImpl:guardedGemini(mock,':memory:'),maxRetries:0,timeoutMs:15000})
      db.prepare("INSERT INTO ndr_shipments(id,tenant_id,ndr_id,awb,brand,reason_code,attempted_at,payment_mode,customer_name,customer_phone,address_line1,city,pincode,items_json,created_at,updated_at) VALUES(1,'test','test','CASE96','Test','UNAVAILABLE','now','COD','Synthetic Canary','9000000001','Synthetic Block','Test','110001','[]','now','now')").run()
      const store=new ConversationStore(db,'test',()=>new Date('2026-01-05T05:00:00Z'))
      const agent=new RescueAgent(store,{provider,writer:new WriteBackService({db,tmsClient:client,logger})})
      const id=agent.start(1).conversation_id
      const send=(s:string)=>agent.receive(id,s)
      if(timeout)vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
      const pending=send(text!+(goal==='private'?'; Synthetic Canary, canary@example.invalid, 9000000001, CASE96':''))
      if(timeout){
        await vi.advanceTimersByTimeAsync(14999)
        expect(aborted).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        expect(aborted).toBe(true)
      }
      const result=await pending
      const s=store.load(id)
      expect(s.data.language).toBe(language)
      expect(prompts).toHaveLength(['network','private','timeout'].includes(goal!)?1:0)
      expect(prompts.join('')).not.toMatch(/canary|9000000001|CASE96|synthetic block|example\.invalid/i)
      expect(checks).toEqual([])
      if(goal!=='stop')expect(posts).toEqual([])
      if(goal==='address'||goal==='return'){
        const action=goal==='return'?'rto':'address_update'
        expect(s.workflow_state).toBe('awaiting_confirmation')
        expect(s.data.pendingConfirmation?.actionType).toBe(action)
        if(goal==='address')expect(s.data.pendingConfirmation?.payload).toEqual({line1,landmark,city,pincode})
        expect((await send('yes')).workflow_state).toBe('resolved')
        await send('yes')
        expect(checks).toEqual(goal==='address'?[pincode]:[])
        expect(posts).toEqual([goal==='address'?'address':'rto'])
        expect(db.prepare("SELECT COUNT(*) FROM tms_writeback_audit WHERE status='succeeded'").pluck().get()).toBe(1)
        return
      }
      expect(s.data.pendingConfirmation).toBeFalsy()
      if(goal==='stop'){
        expect(s.workflow_state).toBe('opted_out')
        expect((await send('STOP')).messages).toEqual([])
        expect((await send('yes')).messages).toEqual([])
        expect(posts).toEqual(['opt-out'])
      }else if(goal==='timeout'||goal==='network'||goal==='private'){
        expect(s.workflow_state).toBe('escalated')
        expect(result.messages[0]?.text).toBe(t.buildEscalationReply(s.data.language,'uncertain'))
      }else{
        expect(s.workflow_state).toBe('collecting_details')
        if(goal==='refund')expect(result.messages[0]?.text).toBe(t.buildNoPromiseReply(s.data.language))
        else if(goal==='unclear')expect(result.messages[0]?.text).toBe(t.buildClarificationReply(s.data.language))
        else{
          const fields=(['line1','landmark','pincode'] as const).filter(k=>!(k==='line1'&&goal==='line'||k==='landmark'&&goal==='landmark'||k==='pincode'&&text!.includes('110001')))
          expect(result.messages[0]?.text).toBe(t.buildMissingAddressDetailsReply(s.data.language,fields))
        }
      }
    }finally{if(timeout)vi.useRealTimers();db.close()}
  })
}
