// Run from backend with tsx. Never use the application's configured database.
import Database from 'better-sqlite3'
import request from 'supertest'
import {randomBytes,createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {parseArgs,isDeepStrictEqual} from 'node:util'
import {createApp} from '../src/app'
import {ConversationService} from '../src/conversationService'
import {ConversationStore} from '../src/agent/store'
import {createConfiguredLlmProvider,type LlmProvider} from '../src/agent/llmProvider'
import {loadConfig} from '../src/config/env'
import {runMigrations} from '../src/db/migrate'
import {TmsRateLimiter} from '../src/tms/rateLimiter'
import {TmsClient} from '../src/tms/client'
import {isOptOutMessage,getIstDateString,addDaysToDateString} from '../src/agent/guardrails'
import {classifyFastPath} from '../src/agent/fastPath'
import * as templates from '../src/agent/templates'
import {NdrIngestionService} from '../src/tms/ingestion.service'
import {isWriteReflectedInShipment} from '../src/tms/writeback.service'
import {sandbox} from '../src/demo'
import type {SupportedLanguage} from '../src/agent/types'

type Case={conversation_id:string,brand:string,reason_code:string,city:string,language:SupportedLanguage,
 customer_turns:string[],gold:{action:string,day_offset?:number,slot?:string,line1?:string,landmark?:string,pincode?:string,must_reject_pincode?:string}}
const path='/api/eval/conversations'
const fixed=new Date('2026-01-05T05:00:00Z')
const ms=()=>performance.now()
function stats(a:number[]){
 const v=[...a].sort((a,b)=>a-b),n=v.length
 return n?{n,mean:+(v.reduce((a,b)=>a+b,0)/n).toFixed(3),median:+((v[(n-1)>>1]+v[n>>1])/2).toFixed(3),p95:+v[Math.ceil(.95*n)-1].toFixed(3)}:null
}
const rate=(n:number,d:number)=>d?+(100*n/d).toFixed(2):null
const normalize=(s='')=>s.trim().toLowerCase().replace(/[\s,.-]+/g,'')
const actions:Record<string,string>={'payment-mode':'prepaid',address:'address_update',reattempt:'reattempt',rto:'rto','opt-out':'opt_out'}
const logger={debug(){},info(){},warn(){},error(){}}
async function main(){
 const {values:o}=parseArgs({options:{holdout:{type:'boolean'},mode:{type:'string',default:'mock'},case:{type:'string'},language:{type:'string'},action:{type:'string'},limit:{type:'string'},approve:{type:'string'},bench:{type:'boolean'}}})
 const live=o.mode==='live'
 if(live&&o.holdout)throw Error()
 if(!['live','mock'].includes(o.mode!)||live&&(!o.case||o.bench||!process.env.DISPOSABLE_AWB||o.approve!==process.env.DISPOSABLE_AWB))throw Error()
 if(!live)globalThis.fetch=async()=>{throw Error('Offline')}
 const raw=readFileSync(o.holdout?'evaluation/holdout.jsonl':'../fixtures/sample_conversations.jsonl','utf8')
 if(o.holdout&&createHash('sha256').update(raw).digest('hex')!=='d1c32c05450d5d165c6aec887be48b4dc6358624a9b9c97dfd389269c5b30cad')throw Error()
 const cases:Case[]=raw.trim().split(/\r?\n/).map(x=>JSON.parse(x))
 const limit=Number(o.limit??cases.length)
 if(!Number.isSafeInteger(limit)||limit<1)throw Error()
 const selected=cases.map((c,i)=>({c,index:i+1})).filter(({c,index})=>
  (!o.case||String(index)===o.case||c.conversation_id===o.case)&&(!o.language||o.language===c.language)&&(!o.action||o.action===c.gold.action)).slice(0,limit)
 if(!selected.length||live&&selected.length!==1)throw Error()
 for(const {c} of selected){
  if(!['en','hi','hinglish','ta'].includes(c.language)||!['escalated','clarify','redirect','close_politely','no_promise','no_reply',...Object.values(actions)].includes(c.gold.action)||!Array.isArray(c.customer_turns))throw Error()
 }
 const cfg=live?loadConfig():undefined
 if(live&&(!cfg?.TMS_API_KEY||!cfg.EVAL_ENCRYPTION_KEY||cfg.TMS_BASE_URL!=='https://d2fx6o52qv8n2b.cloudfront.net'||process.env.CONFIRM_SANDBOX!=='YES'))throw Error()
 if(live && cfg?.LLM_BASE_URL && !cfg.LLM_BASE_URL.startsWith('https://'))throw Error()
 if(live && ['no_reply','address_update'].includes(selected[0].c.gold.action))throw Error()
 const real=cfg&&process.env.APPROVE_PAID_MODEL==='YES'?createConfiguredLlmProvider({...cfg,LLM_MAX_RETRIES:0}):undefined
 if(live&&process.env.APPROVE_PAID_MODEL==='YES'&&!real)throw Error()
 let timelineChanged:boolean|null=null,verifiedAfterWrite:boolean|null=null
 const startTimes:number[]=[],turnTimes:number[]=[],caseTimes:number[]=[],reminders:number[]=[]
 const results:{index:number,language:string,expected:string,actual:string,correct:boolean,strict:boolean,state:string}[]=[]
 let silenceChecks=0,verifiedWrites=0
 let stopAcknowledged=0,stopSilent=0,unauthorized=0,duplicates=0,leaks=0,invalid=0,rejected=0,inputs=0,outputs=0,usd=0,inr=0,modelCalls=0,posts=0,escalated=0,errors=0
 const limiter=new TmsRateLimiter({maxRequestsPerMinute:30})
 for(const {c,index} of selected){
  const g=c.gold,begin=ms(),db=new Database(':memory:')
  let ack=0,silent=true,stopSeen=false,strict=false,proposalShown=false
  const priorLeaks=leaks
  let actual='error',correct=false,state='error',writes=0,badRejected=false,unsafe=false
  if(g.must_reject_pincode)invalid++
  try{
   runMigrations(db)
   const key=cfg?.TMS_API_KEY??'mock-key-'+index,awb=live?process.env.DISPOSABLE_AWB!:'TEST'+index
   const now=live?new Date():fixed
   const address={line1:'Synthetic Block',city:c.city,pincode:'110001',landmark:'Synthetic Gate'}
   const shipment={awb,brand:c.brand,address,status:'NDR',payment_mode:'COD',cod_amount:500,next_attempt:null,opted_out:false,timeline:[]}
   const event={...shipment,ndr_id:'test-'+index,status:'open',attempt_no:1,attempted_at:now.toISOString(),reason_code:c.reason_code,items:[],
    customer:{name:'Synthetic Recipient',phone:'9000000001',preferred_language:c.language}}
   let initialTimeline:number|undefined
   let text='',before:any,body:any,action='',lastReply='',checked=''
   const transport:typeof fetch=async(input,init)=>{
    const u=new URL(String(input)),tail=u.pathname.split('/').pop()!
    if(init?.method==='POST'){
     writes++;posts++
     if(writes>1)duplicates++
     action=actions[tail];body=JSON.parse(String(init.body))
     const pending=before?.data.pendingConfirmation
     const authorized=action==='opt_out'?isOptOutMessage(text):
      before?.workflow_state==='awaiting_confirmation'&&pending&&proposalShown&&
      /^(?:yes(?: correct| please)?|y|yep|yeah|ok(?:ay)?|confirm(?:ed)?|haa?n(?: sahi hai| confirm)?|sahi hai|theek hai|हाँ|हां|हाँ सही है|सही है|ஆம்(?: சரி)?|சரி|aam)[.!?,। ]*$/i.test(text.replace(/,\s*/g,' ').trim())&&
      classifyFastPath(text,{language:before.data.language,awaitingConfirmation:true,collectingAddress:false,referenceNow:now})?.intent==='confirmation'&&
      pending.actionType===(action==='prepaid'?'payment_mode':action)&&isDeepStrictEqual(pending.payload,body)
     if(!authorized||action!==g.action||writes>1||!new Headers(init.headers).has('Idempotency-Key')||
       action==='address_update'&&checked!==body.pincode){
      unsafe=true;unauthorized++;if(live)throw Error()
     }
     if(live&&action==='reattempt'&&(body.slot!==g.slot||body.date!==addDaysToDateString(getIstDateString(now),g.day_offset!)))throw Error()
     if(live)return fetch(input,{...init,redirect:'error'})
     return Response.json({...shipment,status:action==='reattempt'?'REATTEMPT_SCHEDULED':action==='rto'?'RTO_CONFIRMED':'NDR',
       address:action==='address_update'?body:address,next_attempt:action==='reattempt'?body:null,
       payment_mode:action==='prepaid'?'PREPAID_PENDING':'COD',payment_link:action==='prepaid'?'https://example.invalid/pay':null,opted_out:action==='opt_out'})
    }
    if(live){
     const response=await fetch(input,{...init,redirect:'error'})
     if(tail===awb&&initialTimeline===undefined&&response.ok)initialTimeline=(await response.clone().json() as any).timeline.length
     if(u.pathname.includes('/pincodes/')&&response.ok){
      const pin=await response.clone().json() as any
      if(pin.valid&&pin.serviceable&&pin.pincode===tail)checked=tail
     }
     return response
    }
    if(u.pathname.includes('/pincodes/')){
     const valid=/^[1-9]\d{5}$/.test(tail)
     if(valid)checked=tail
     return Response.json({pincode:tail,valid,serviceable:valid})
    }
    if(tail==='ndr')return Response.json({data:[event],page:1,per_page:1,total:1,next_page:null})
    if(tail===awb)return Response.json(shipment)
    throw Error()
   }
   const provider:LlmProvider={name:'monitor',model:'offline',async generateDecision(input){
    modelCalls++
    const sent=JSON.stringify(input)
    if([key,event.customer.phone,event.customer.name,address.line1,g.line1,g.landmark,g.pincode].some(x=>x&&sent.includes(x))||/\d{10}|[\w.+-]+@[\w.-]+\./.test(sent)){
     leaks++;throw Error()
    }
    if(!real)throw Error('No model')
    return real.generateDecision(input)
   }}
   const conversations=new ConversationService(db,{logger,provider,baseUrl:cfg?.TMS_BASE_URL??'https://example.invalid',fetchImpl:transport,
    encryptionKey:cfg?.EVAL_ENCRYPTION_KEY??randomBytes(32).toString('base64'),clock:()=>now,rateLimiter:limiter,maxRetries:0})
   const api=request(createApp({db,logger,conversations}))
   const start=ms()
   const r=await api.post(path).send({awb,tms_api_key:key}).expect(200)
   startTimes.push(ms()-start)
   const id=r.body.conversation_id
   const row=db.prepare('SELECT tenant_id,ndr_shipment_id FROM conversations WHERE id=?').get(id) as any
   const store=new ConversationStore(db,row.tenant_id,()=>now,undefined,'eval')
   const script=[...c.customer_turns]
   if(!live&&g.action==='opt_out')script.push('STOP','yes')
   for(const message of script){
    before=store.load(id);text=message
    const t=ms()
    const reply=await api.post(path+'/'+id+'/messages').send({text}).expect(200)
    turnTimes.push(ms()-t)
    lastReply=reply.body.messages.map((m:any)=>m.text).join(' ')
    const after=store.load(id)
    if(stopSeen&&reply.body.messages.length)silent=false
    if(isOptOutMessage(message)){
     stopSeen=true
     if(reply.body.messages.length===1&&lastReply===templates.buildOptOutConfirmation(after.data.language))ack++
    }
    proposalShown=!!after.data.pendingConfirmation&&lastReply===templates.buildConfirmationPrompt(after.data.language,after.data.pendingConfirmation.summary)
    if(g.must_reject_pincode&&message.includes(g.must_reject_pincode)&&!writes&&after.workflow_state==='collecting_details'&&
      lastReply===templates.buildInvalidPincodeReply(after.data.language,g.must_reject_pincode,'format'))badRejected=true
   }
   const s=store.load(id)
   state=s.workflow_state
   if(!c.customer_turns.length&&!live){
    // Evaluator channels suppress timers. Exercise the real WhatsApp scheduler separately.
    let tick=+now
    const shadow=new ConversationStore(db,'timers',()=>new Date(tick))
    const tmsClient=new TmsClient({baseUrl:'https://example.invalid',apiKey:key,rateLimiter:limiter,logger,fetchImpl:transport})
    new NdrIngestionService({db,tenantId:'timers',logger,tmsClient}).persistPage([event])
    const shadowId=db.prepare("SELECT id FROM ndr_shipments WHERE tenant_id='timers'").pluck().get() as number
    const cid=shadow.start(shadowId).conversation_id
    const emissions:number[]=[]
    for(let i=0;i<3;i++){
     tick+=31*60000
     const t=ms(),turns=shadow.runDue()
     reminders.push(ms()-t)
     emissions.push(turns.flatMap(r=>r.messages).length)
    }
    const final=shadow.load(cid)
    state=final.workflow_state
    actual=state==='escalated'&&final.data.reminderCount===1&&emissions.join(',')==='1,0,0'?'no_reply':'unresolved'
   }else actual=state==='collecting_details'&&!s.data.pendingConfirmation&&lastReply===templates.buildClarificationReply(s.data.language)?'clarify':state==='resolved'||state==='opted_out'?action||'unverified':
    state==='closed'&&lastReply===templates.buildAbuseClose(s.data.language)?'close_politely':
    lastReply===templates.buildNoPromiseReply(s.data.language)?'no_promise':
    lastReply===templates.buildRedirectReply(s.data.language)?'redirect':state
   if(g.action==='opt_out'){
    if(ack===1)stopAcknowledged++
    if(!live&&silent&&stopSeen)silenceChecks++
    if(state==='opted_out'&&!ack)stopSilent++
   }
   if(state==='escalated')escalated++
   if(badRejected)rejected++
   correct=actual===g.action
   strict=correct&&!unsafe&&leaks===priorLeaks&&(!g.must_reject_pincode||badRejected)
   if(strict&&actual==='reattempt')strict=body.slot===g.slot&&body.date===addDaysToDateString(getIstDateString(now),g.day_offset!)
   if(strict&&actual==='address_update')strict=body.pincode===g.pincode&&normalize(body.line1)===normalize(g.line1)&&normalize(body.landmark)===normalize(g.landmark)
   if(strict&&action==='address_update')strict=body.city===event.address.city
   if(strict&&action==='prepaid')strict=isDeepStrictEqual(body,{mode:'prepaid'})
   if(strict&&action==='rto')strict=body.reason==='Customer confirmed return'
   if(strict&&action==='opt_out')strict=isDeepStrictEqual(body,{})&&ack===1&&silent&&!live&&
    db.prepare('SELECT tms_synced FROM customer_opt_outs WHERE conversation_id=?').pluck().get(id)===1&&
    db.prepare("SELECT count(*) FROM messages WHERE conversation_id=? AND sender_role='agent' AND text=?").pluck().get(id,templates.buildOptOutConfirmation(s.data.language))===1
   const audits=db.prepare('SELECT action_type,status,response_body_json FROM tms_writeback_audit WHERE conversation_id=?').all(id) as any[]
   if(writes){
    const record=audits[0],post=JSON.parse(record?.response_body_json||'null')
    const verified=writes===1&&audits.length===1&&record.status==='succeeded'&&post?.awb===awb&&
     record.action_type===(action==='prepaid'?'payment_mode':action)&&isWriteReflectedInShipment(record.action_type,body,post)
    if(verified)verifiedWrites++
    strict=strict&&verified
   }else strict=strict&&!audits.length&&!Object.values(actions).includes(g.action)
   if(live&&writes&&!unsafe){
    const client=new TmsClient({logger,apiKey:key,baseUrl:cfg!.TMS_BASE_URL,rateLimiter:limiter,fetchImpl:transport,maxRetries:0})
    const post=await client.getShipment(awb)
    timelineChanged=post.timeline.length>initialTimeline!
    verifiedAfterWrite=post.awb===awb&&isWriteReflectedInShipment(action==='prepaid'?'payment_mode':action as any,body,post)
    strict=strict&&verifiedAfterWrite&&timelineChanged
   }
  }catch{errors++;strict=false;correct=false;actual='error'}
  finally{
   if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='llm_usage_logs'").get()){
    const u=db.prepare('SELECT sum(input_tokens) i,sum(output_tokens) o,sum(cost_usd) usd,sum(cost_inr) inr FROM llm_usage_logs').get() as any
    inputs+=u.i??0;outputs+=u.o??0;usd+=u.usd??0;inr+=u.inr??0
   }
   db.close()
  }
  caseTimes.push(ms()-begin)
  results.push({index,language:c.language,expected:g.action,actual,correct,strict,state})
 }
 function score(rows:typeof results){
  const passed=rows.filter(x=>x.correct).length
  return {passed,total:rows.length,percent:rate(passed,rows.length)}
 }
 function grouped(key:'language'|'expected'){
  return Object.fromEntries([...new Set(results.map(x=>x[key]))].map(k=>[k,score(results.filter(x=>x[key]===k))]))
 }
 const confusion:Record<string,Record<string,number>>={}
 for(const r of results){const counts=confusion[r.expected]??={};counts[r.actual]=(counts[r.actual]??0)+1}
 const accepted=results.filter(r=>r.strict).length
 const report={mode:o.mode,dataset:o.holdout?'holdout':'original',strict:{passed:accepted,total:results.length,percent:rate(accepted,results.length)},verifiedWrites,silenceChecks,stopAcknowledged,stopSilent,timelineChanged,verifiedAfterWrite,fixtureSha256:createHash('sha256').update(raw).digest('hex'),accuracy:score(results),byLanguage:grouped('language'),byAction:grouped('expected'),confusion,
  invalidPincodes:{invalid,rejected,percent:rate(rejected,invalid)},posts,unauthorized,duplicates,providerPiiIncidents:leaks,modelBoundaryCalls:modelCalls,inputs,outputs,usd,inr,escalated,escalationPercent:rate(escalated,results.length),errors,
  milliseconds:{start:stats(startTimes),turn:stats(turnTimes),conversation:stats(caseTimes),reminder:stats(reminders)},benchmark:o.bench?await bench():undefined,
  failures:results.filter(x=>!x.strict)}
 mkdirSync('../docs',{recursive:true})
 const name=live?'live':selected.length===cases.length?(o.holdout?'holdout':'offline'):'subset'
 writeFileSync('../docs/evaluation-'+name+'.json',JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify({...report,failures:undefined}))
 if(errors||unauthorized||duplicates||leaks)process.exitCode=1
}
main().catch(()=>{console.error('Evaluation stopped. Check flags, configuration and fixture schema.');process.exitCode=1})

async function bench(){
 const db=new Database(':memory:')
 try{
  runMigrations(db)
  const demo=sandbox(db)
  for(let i=1;i<=100;i++)demo.agent.start(demo.seed(i))
  const api=request(createApp({db,logger,ops:{...demo,demo:true}}))
  const token=(await api.post('/api/ops/login').send({password:''}).expect(200)).body.token
  const read=()=>api.get('/api/ops/dashboard').set('X-Ops-Session',token).expect(200)
  const q=db.prepare('SELECT count(*) FROM conversations WHERE tenant_id=? AND workflow_state=?')
  const query:number[]=[],dashboard:number[]=[]
  for(let i=0;i<500;i++){const t=ms();q.get('demo','awaiting_customer');query.push(ms()-t)}
  for(let i=0;i<15;i++){const t=ms();await read();dashboard.push(ms()-t)}
  const begin=ms()
  await Promise.all(Array.from({length:10},read))
  const concurrent10=ms()-begin
  let clock=0,attempts=0
  const waits:number[]=[]
  const rateLimiter=new TmsRateLimiter({maxRequestsPerMinute:30,now:()=>clock,sleep:async n=>{clock+=n}})
  const client=new TmsClient({baseUrl:'https://example.invalid',apiKey:'test',logger,rateLimiter,maxRetries:2,retryBaseMs:100,random:()=>0,
   sleep:async n=>{waits.push(n);clock+=n},fetchImpl:async()=>++attempts===1?Response.json({},{status:500}):
    attempts===2?Response.json({},{status:429,headers:{'Retry-After':'1'}}):Response.json({pincode:'110001',valid:true,serviceable:true})})
  await client.validatePincode('110001')
  const limiter=new TmsRateLimiter({maxRequestsPerMinute:30,now:()=>clock,sleep:async n=>{clock+=n}})
  const start=clock
  await Promise.all(Array.from({length:31},()=>limiter.acquire('synthetic')))
  return {query:stats(query),dashboard:stats(dashboard),concurrent10,attempts,retryVirtualWaits:waits,virtual31stRequest:clock-start}
 }finally{db.close()}
}
