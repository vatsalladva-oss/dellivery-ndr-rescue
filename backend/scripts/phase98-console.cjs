// No TMS transport, model or delivery adapter. Use only an in-memory copy.
const DB=require('better-sqlite3'), assert=require('node:assert/strict'),express=require('express')
const {createApp}=require('../dist/app'),{ConversationStore}=require('../dist/agent/store')
const {RescueAgent}=require('../dist/agent/agent'),{NdrIngestionService}=require('../dist/tms/ingestion.service')
const logger={info(){},warn(){},debug(){},error(){}}
const request=require('supertest')
let stage='snapshot',browser,server
async function check(){
 const src=new DB('data/phase98-eval.sqlite',{readonly:true})
 const db=new DB(src.serialize());src.close()
 const tenant=db.prepare('select tenant_id from conversations').pluck().get()
 const agent=new RescueAgent(new ConversationStore(db,tenant))
 const writer={execute:async()=>{throw Error('disabled')}}
 const api=createApp({db,logger,ops:{agent,writer,demo:true}})
 const http=request(api)
 const token=(await http.post('/api/ops/login').send({password:''})).body.token
 async function call(path,data,method=data?'post':'get'){
  const r=await http[method]('/api/ops/'+path).set('X-Ops-Session',token).send(data)
  assert.equal(r.status,200)
  return r.body
 }
 const native=await call('dashboard')
 const audit=await call('audit')
 console.log('native visible',native.total,'scheduled',native.scheduled,'audits',audit.length)
 assert.equal(audit.length,3)
 assert.equal(native.total,0)
 assert.equal(native.scheduled,0)
 assert(audit.every(x=>x.status==='succeeded'&&x.attempts===1))
 assert.equal((await call('conversations')).total,0)
 stage='projection'
 db.exec("UPDATE ndr_shipments SET source='poll'; UPDATE conversations SET channel='whatsapp',is_eval=0")
 const e=require('../data/phase98-ops.json')
 const svc=new NdrIngestionService({db,tenantId:tenant,logger})
 svc.persistPage([{...e,customer:{name:'Test',phone:'0000000000',preferred_language:'ta'},address:{line1:'Test',city:'Test',pincode:'000000'},items:[]}])
 const id=agent.start(db.prepare('select id from ndr_shipments where awb=?').pluck().get(e.awb)).conversation_id
 stage='metrics'
 const stats=await call('dashboard')
 console.log('summary',stats.total,stats.scheduled,stats.addresses,stats.rto,stats.resolved)
 assert.deepEqual([stats.total,stats.scheduled,stats.addresses,stats.rto],[4,1,1,1])
 const list=await call('shipments')
 assert.equal(list.total,4)
 assert.equal((await call('shipments?q='+encodeURIComponent(e.awb))).total,1)
 assert.equal((await call('conversations')).total,4)
 for(const x of list.items){
  const detail=await call('shipments/'+x.id)
  assert(detail.timeline.length)
  if(x.awb!==e.awb)assert.equal(detail.audit.length,1)
  assert((await call('conversations/'+x.conversation+'/messages')).length)
 }
 stage='operator'
 const chat='conversations/'+id+'/'
 await call(chat+'takeover',{})
 await agent.receive(id,'cancel my order')
 assert.equal(agent.store.load(id).workflow_state,'human_takeover')
 await call(chat+'reply',{text:'I can help with your delivery.'})
 assert((await call(chat+'messages')).some(x=>x.role==='human_ops'))
 await call(chat+'release',{})
 assert.equal(agent.store.load(id).workflow_state,'awaiting_customer')
 await call('brands',{brand:e.brand,languages:['ta','en'],reattempt:true,address:true,prepaid:false,reminder:false,sla:20,cost:100},'put')
 assert((await call('brands')).some(x=>x.brand===e.brand&&x.sla===20))
 stage='browser'
 const host=express()
 host.use('/api', (req,res,next)=>{req.url='/api'+req.url;api(req,res,next)})
 host.use(express.static('../frontend/dist'))
 host.use((req,res)=>res.sendFile(require('path').resolve('../frontend/dist/index.html')))
 server=host.listen(0,'127.0.0.1')
 await new Promise(resolve=>server.once('listening',resolve))
 const origin='http://127.0.0.1:'+server.address().port
 browser=await require('playwright').chromium.launch({channel:'chrome',headless:true})
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}})
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
  const errors=[]
  page.on('pageerror',()=>errors.push('script'))
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status())})
  for(const path of ['dashboard','shipments','inbox','simulator','audit','brands']){
   stage=width+' '+path
   await page.goto(origin+'/'+path,{waitUntil:'networkidle'})
   await page.waitForSelector('.shell main',{timeout:4000})
   const result=await page.evaluate(()=>[document.documentElement.scrollWidth<=innerWidth,document.querySelector('main').innerText.length>35])
   console.log(stage,result,errors.length)
   assert(result.every(Boolean)&&!errors.length)
  }
  await page.close()
 }
 db.close()
}
check().catch(e=>{console.log('stopped',stage,e.name,String(e.stack).match(/console\.cjs:\d+/g));process.exitCode=1}).finally(async()=>{await browser?.close();server?.close()})
