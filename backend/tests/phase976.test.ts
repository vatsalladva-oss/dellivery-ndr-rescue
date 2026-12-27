import {expect,it,vi} from 'vitest'
import Database from 'better-sqlite3'
import {mkdtempSync,readFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {sandbox} from '../src/demo'
import {runMigrations} from '../src/db/migrate'
import {RescueAgent} from '../src/agent/agent'
import {OpenAiCompatibleLlmProvider,MockLlmProvider,type LlmProvider} from '../src/agent/llmProvider'
import {gemini35,geminiBase,guardedGemini} from '../src/agent/freeGemini'
import {Availability} from '../src/agent/availability'
import {safeCustomerMessage} from '../src/agent/piiRedactor'
const missed=readFileSync('evaluation/holdout975.jsonl','utf8').trim().split('\n').slice(-3).map(x=>JSON.parse(x).message as string)
const groups=[
 ['reattempt_scheduling','நேரத்தை மாற்றவும்','பார்சல் வருகையை தள்ளி வையுங்கள்','இப்போது வீட்டில் இல்லை பின்னர் வரவும்','நேரம் மாற்ற முடியுமா','delivery neram maathunga','பார்சல் நேரத்தை மாத்துங்க','நேரத்துல இருக்கமாட்டேன் பிறகு வரவும்','konjam appuram delivery venum'],
 ['address_correction','வீட்டுக்கு பதிலாக அலுவலகத்துக்கு அனுப்புங்க','என் முகவரியை மாற்றவும்','வேறு இடத்துக்கு அனுப்புங்கள்','officeku anuppunga','வீட்டுல இல்லை பணியிடத்துக்கு அனுப்பவும்','delivery mugavari maathanum','பார்சலை ஆபீசுக்கு கொடுங்க','பொருளை வேலை செய்யும் இடத்திற்கு அனுப்புங்கள்'],
 ['cod_to_prepaid','முன்கூட்டியே பணம் கட்டணும்','panam munnaadi kattanum','payment முன்பே செலுத்தணும்','பணம் செலுத்த வேண்டும்'],
 ['refund_or_discount','பணத்தை திருப்பி கொடுங்கள்','kaasu thiruppi kudunga','தொகையை திருப்பித் தரவும்','என் காசை திருப்புங்க'],
 ['unclear','ரத்து செய்யாதீர்கள்','cancel pannatheenga','பார்சல் கேன்சல் வேண்டாங்க','ரத்து வேண்டாம்','என்ன செய்வது தெரியல','இன்னும் முடிவு எடுக்கவில்லை','enakku puriyala','பார்சல் விஷயத்தில் குழப்பம்']
] as const
function setup(provider:LlmProvider){
 const db=new Database(':memory:')
 runMigrations(db)
 const demo=sandbox(db)
 const sid=demo.seed(1)
 db.prepare("UPDATE ndr_shipments SET preferred_language='ta',reason_code='CUSTOMER_UNREACHABLE', payment_mode='COD'").run()
 const execute=vi.fn().mockRejectedValue(Error('mock'))
 const agent=new RescueAgent(demo.agent.store,{provider,writer:{execute}})
 return {db,execute,agent,id:agent.start(sid).conversation_id}
}
const cases=groups.flatMap(([intent,...texts])=>texts.map((message:string)=>({intent,message})))
cases.push(...missed.map((message,i)=>({intent:groups[[0,1,4][i]!]![0],message})))
for(const [i,{message,intent}] of cases.entries()){
 it('Tamil '+(i>=32?'replay ':'development ')+i,async()=>{
  const safe=safeCustomerMessage(message,{})
  expect(safe).toMatch(/ta:|[அ-௿]|delivery|cancel|panam|office|thiruppi|puriyala/)
  const provider=new MockLlmProvider(()=>({intent,confidence:.99,language:'ta',reply:'ok',extracted:{}}))
  const {agent,id,execute,db}=setup(provider)
  try{
   await agent.receive(id,message)
   const s=agent.store.load(id)
   expect(execute).not.toHaveBeenCalled()
   expect(s.data.pendingConfirmation?.actionType).not.toBe('rto')
   expect(s.workflow_state).not.toBe('escalated')
   expect(s.data.lastIntent).toBe(intent)
   if(i>=32){
    expect(provider.calls).toHaveLength(1)
    expect(s.data.lastIntent).toBe(intent)
    expect(s.workflow_state).toBe('collecting_details')
   }
  }finally{db.close()}
 })
}
it('masks identity and address before category matching',()=>{
 const safe=safeCustomerMessage('பார்சல் நேரத்தை மாற்றவும் வேலை மரம் 9000000001 x@example.invalid',{customerName:'வேலை',addressLine1:'மரம்'})
 expect(safe).not.toMatch(/வேலை|மரம்|9000000001|@|invalid|ta:work/)
 expect(()=>safeCustomerMessage('பணம் கட்ட OTP 123456',{})).toThrow()
})
const unavailable=(after='0',message='unavailable')=>Response.json({error:{code:503,status:'UNAVAILABLE',message}},{status:503,headers:{'retry-after':after}})
const ok=()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({intent:'cod_to_prepaid',language:'en',confidence:1,extracted:{},reply:'ok'})}}]})
const input={systemPrompt:'test',userMessage:'test'}
function make(send:typeof fetch,availability=new Availability(1),timeoutMs=5000){
 return new OpenAiCompatibleLlmProvider({apiKey:'fake',baseUrl:geminiBase,model:gemini35,structured:true,availability,fetchImpl:send,timeoutMs})
}
it('honours Retry-After and reserves both attempts',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'retry-')),file=join(dir,'test.sqlite')
 const send=vi.fn().mockResolvedValueOnce(unavailable('1')).mockResolvedValueOnce(ok())
 const start=Date.now()
 try{
  await make(guardedGemini(send,file)).generateDecision(input)
  expect(Date.now()-start).toBeGreaterThanOrEqual(990)
  const db=new Database(file)
  try{expect(db.prepare('select count(*) from calls').pluck().get()).toBe(2)}finally{db.close()}
 }finally{unlinkSync(file);rmdirSync(dir)}
})
it('bounds retries, exhausts global budget, opens then recovers',async()=>{
 const send=vi.fn(async()=>unavailable())
 const circuit=new Availability(1),p=make(send,circuit)
 for(let i=0;i<3;i++)await expect(p.generateDecision(input)).rejects.toThrow()
 expect(send).toHaveBeenCalledTimes(3)
 expect(circuit.open).toBe(true)
 const now=Date.now()
 const clock=vi.spyOn(Date,'now').mockReturnValue(now+31000)
 try{await make(async()=>ok(),circuit).generateDecision(input);expect(circuit.open).toBe(false)}finally{clock.mockRestore()}
})
for(const [i,response] of [unavailable('90'),unavailable('0','quota'),unavailable('0','billing'),new Response('',{status:401}),new Response('',{status:429}),new Response('{'),Response.json({choices:[]}),new Response('bad',{status:503})].entries()){
 it('never retries ineligible response or beyond deadline '+i,async()=>{
  const send=vi.fn(async()=>response)
  await expect(make(send).generateDecision(input)).rejects.toThrow()
  expect(send).toHaveBeenCalledTimes(1)
 })
}
for(const action of ['stop','takeover','stale','exhausted']){
 it(action+' during classification with duplicate inbound protection',async()=>{
  const send=vi.fn(async()=>{
   if(action==='stale'){await new Promise(r=>setTimeout(r,150));return ok()}
   return unavailable()
  })
  const {agent,id,execute,db}=setup(make(send))
  try{
   const text='I would like to pay the balance right now please'
   const pending=agent.receive(id,text,'same')
   await agent.receive(id,text,'same')
   await new Promise(r=>setTimeout(r,60))
   if(action==='stop')await agent.receive(id,'STOP')
   if(action==='takeover'||action==='stale')agent.takeOver(id,'staff')
   await pending
   const s=agent.store.load(id)
   expect(s.workflow_state).toBe(action==='stop'?'opted_out':action==='exhausted'?'escalated':'human_takeover')
   expect(s.data.pendingConfirmation).toBeFalsy()
   expect(send).toHaveBeenCalledTimes(action==='exhausted'?2:1)
   if(action!=='stop')expect(execute).not.toHaveBeenCalled()
  }finally{db.close()}
 })
}
