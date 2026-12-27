import {afterEach,beforeEach,it,expect,vi} from 'vitest'
import Database from 'better-sqlite3'
import {runMigrations} from '../src/db/migrate'
import {FirstOutreach,simulatedWhatsApp} from '../src/firstOutreach'
import {NdrIngestionService} from '../src/tms/ingestion.service'
import {ConversationStore} from '../src/agent/store'
import {RescueAgent} from '../src/agent/agent'
import {buildGreeting,buildOptOutConfirmation} from '../src/agent/templates'
import {loadConfig} from '../src/config/env'
import {createLogger} from '../src/utils/logger'
import {createApp} from '../src/app'
import {sandbox} from '../src/demo'
import request from 'supertest'
import type {NdrEvent} from '../src/tms/types'
import type {TmsClient} from '../src/tms/client'

let db:Database.Database,store:ConversationStore,clock:number
const logger=createLogger('error')
const event=(id='a'):NdrEvent=>({
 awb:'mock-'+id,ndr_id:id,brand:'Example',reason_code:'COD_NOT_READY',attempt_no:1,
 attempted_at:new Date(clock-60000).toISOString(),payment_mode:'COD',cod_amount:10,
 customer:{name:'Synthetic',phone:'9000000011',preferred_language:'hi'},
 address:{line1:'Demo',city:'Test',pincode:'110001'},items:[]
})
const service=(outreach=new FirstOutreach(store),listNdrs=vi.fn(async()=>({page:1,next_page:null,data:[event()]})))=>
 new NdrIngestionService({db,logger,tenantId:store.tenant,tmsClient:{listNdrs} as unknown as TmsClient,pollIntervalMs:5000,outreach})
const job=()=>db.prepare('SELECT * FROM first_outreach').get() as any
const count=(table:string)=>db.prepare('SELECT count(*) FROM '+table).pluck().get()
beforeEach(()=>{
 clock=Date.parse('2026-01-05T10:00Z')
 db=new Database(':memory:');runMigrations(db)
 store=new ConversationStore(db,'local',()=>new Date(clock))
})
afterEach(()=>{vi.useRealTimers();db.close()})

it('defaults to disabled and parses only explicit boolean strings',()=>{
 for(const NODE_ENV of ['development','test','production'])expect(loadConfig({NODE_ENV}).TMS_POLL_ENABLED).toBe(false)
 expect(loadConfig({TMS_POLL_ENABLED:'true'}).TMS_POLL_ENABLED).toBe(true)
 expect(loadConfig({TMS_POLL_ENABLED:'false'}).TMS_POLL_ENABLED).toBe(false)
 expect(()=>loadConfig({TMS_POLL_ENABLED:'yes'})).toThrow()
})
it('starts immediately, prevents overlap, drains on shutdown and restores tenant progress',async()=>{
 vi.useFakeTimers()
 let release!:()=>void
 const block=new Promise<void>(r=>{release=r})
 const list=vi.fn(async()=>{await block;return {page:1,next_page:null,data:[event()]}})
 const poll=service(undefined,list)
 poll.startPolling();poll.startPolling()
 await vi.advanceTimersByTimeAsync(11000)
 expect(list).toHaveBeenCalledTimes(1)
 const done=poll.shutdown()
 release();await done
 await vi.advanceTimersByTimeAsync(6000)
 expect(list).toHaveBeenCalledTimes(1)
 expect(service().getStatus().lastRun?.status).toBe('completed')
 expect(service().getStatus().lastSuccessfulPage).toBe(1)
 store=new ConversationStore(db,'other')
 expect(service().getStatus().lastRun).toBeNull()
})
it('stores one simulated first contact, uses preferred language and tracks SLA independently of receipt',async()=>{
 const poll=service()
 await poll.syncOpenNdrs();await service().syncOpenNdrs()
 expect(count('messages')).toBe(1)
 expect(job()).toMatchObject({status:'simulated_sent',attempts:1,sent_at:null,confirmed_receipt_at:null})
 expect(Date.parse(job().due_at)-clock).toBe(29*60000)
 expect(db.prepare('SELECT text FROM messages').pluck().get()).toBe(buildGreeting('hi',{brand:'Example',reasonCode:'COD_NOT_READY',codAmount:10}))
 const app=createApp({db,logger,ingestionService:poll,ops:{...sandbox(db,'local'),demo:true}})
 await request(app).get('/api/ops/polling').expect(401)
 const login=await request(app).post('/api/ops/login').send({password:''})
 const res=await request(app).get('/api/ops/polling').set('X-Ops-Session',login.body.token).expect(200)
 expect(res.body.queue.simulated).toBe(1)
})
it('skips closed, non-COD, opted out and duplicate active AWBs',async()=>{
 const poll=service()
 poll.persistPage([{...event('x'),status:'closed'},{...event('y'),payment_mode:'PREPAID'},event(),{...event('b'),awb:event().awb}],'poll',true)
 expect(count('first_outreach')).toBe(1)
 await new RescueAgent(store).receive(job().conversation_id,'STOP')
 poll.persistPage([event('new')],'poll',true)
 expect(count('first_outreach')).toBe(1)
 expect(job().status).toBe('cancelled')
})
it('retries after reconstruction and schedules just one reminder from simulated send',async()=>{
 const failing=new FirstOutreach(store,{name:'simulated_whatsapp',send(){throw Error()}})
 await service(failing).syncOpenNdrs()
 expect(job().status).toBe('queued')
 clock+=31*60000
 expect(store.runDue()).toEqual([])
 const recovered=new FirstOutreach(new ConversationStore(db,'local',()=>new Date(clock)),simulatedWhatsApp)
 expect(recovered.drain()).toBe(1)
 expect(job().attempts).toBe(2)
 expect(store.runDue()).toEqual([])
 clock+=31*60000
 expect(store.runDue()[0]?.messages).toHaveLength(1)
 clock+=31*60000
 expect(store.runDue()[0]?.workflow_state).toBe('escalated')
 expect(store.runDue()).toEqual([])
})
it('cancels queued work on human takeover and does not requeue after release',()=>{
 const poll=service(),agent=new RescueAgent(store)
 poll.persistPage([event()],'poll',true)
 agent.takeOver(job().conversation_id,'op')
 agent.resume(job().conversation_id,'op')
 expect(new FirstOutreach(store).drain()).toBe(0)
 expect(job().status).toBe('cancelled')
})
it.each(['en','hi','hinglish','ta'] as const)('acknowledges STOP once in %s across concurrent requests, failure and restart',async lang=>{
 const e=event();e.customer.preferred_language=lang
 service().persistPage([e],'poll',true)
 const id=job().conversation_id
 const agent=new RescueAgent(store,{writer:{execute:async()=>{throw Error()}}})
 const replies=await Promise.all([agent.receive(id,'STOP'),agent.receive(id,'STOP')])
 expect(replies.flatMap(r=>r.messages)).toEqual([{text:buildOptOutConfirmation(lang)}])
 const again=new RescueAgent(new ConversationStore(db,'local'))
 for(const text of ['STOP','yes','pay online'])expect((await again.receive(id,text)).messages).toEqual([])
 expect(db.prepare('SELECT tms_synced FROM customer_opt_outs').pluck().get()).toBe(0)
 expect(job().status).toBe('cancelled')
})
