import {it,expect} from 'vitest'
import Database from 'better-sqlite3'
import {mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {runMigrations} from '../src/db/migrate'
import {ConversationStore} from '../src/agent/store'
import {buildGreeting} from '../src/agent/templates'
import {FirstOutreach,simulatedWhatsApp} from '../src/firstOutreach'
import {NdrIngestionService} from '../src/tms/ingestion.service'
import {TmsClient} from '../src/tms/client'
import {TmsRateLimiter} from '../src/tms/rateLimiter'
import {createLogger} from '../src/utils/logger'

it.each(['en','hi','hinglish','ta'] as const)('recovers a queued %s greeting from disk after a failed simulation and repeated poll',async language=>{
  const dir=mkdtempSync(join(tmpdir(),'outreach-check-'))
  const file=join(dir,'check.db')
  let db=new Database(file)
  let now=Date.parse('2026-01-05T06:00:00Z')
  const logger=createLogger('error')
  const originalAttempt=new Date(now-120000).toISOString()
  const event={awb:'demo-shipment',ndr_id:'isolated',brand:'Synthetic',reason_code:'ADDRESS_ISSUE',
    attempt_no:1,attempted_at:originalAttempt,payment_mode:'COD',cod_amount:100,
    customer:{name:'Demo',phone:'9000000012',preferred_language:language},
    address:{line1:'Synthetic',city:'Test',pincode:'110001'},items:[]}
  const tmsClient=new TmsClient({logger,baseUrl:'https://example.invalid',apiKey:'synthetic',
    rateLimiter:new TmsRateLimiter({maxRequestsPerMinute:30}),
    fetchImpl:async()=>Response.json({data:[event],page:1,per_page:50,total:1,next_page:null})})
  const boot=(fail:boolean)=>{
    runMigrations(db)
    const store=new ConversationStore(db,'offline',()=>new Date(now))
    const outreach=new FirstOutreach(store,fail?{name:'simulated_whatsapp',send(){throw Error('simulated')}}:simulatedWhatsApp)
    return {store,poll:new NdrIngestionService({db,tenantId:'offline',logger,tmsClient,outreach})}
  }
  try{
    const first=boot(true)
    await first.poll.syncOpenNdrs()
    expect(db.prepare('SELECT status FROM first_outreach').pluck().get()).toBe('queued')
    const id=db.prepare('SELECT id FROM conversations').pluck().get() as string
    db.close()
    now+=31000
    db=new Database(file)
    const second=boot(false)
    expect(second.poll.getStatus().lastRun?.insertedCount).toBe(1)
    expect((await second.poll.syncOpenNdrs()).insertedCount).toBe(0)
    expect(db.prepare('SELECT count(*) FROM conversations').pluck().get()).toBe(1)
    expect(db.prepare('SELECT text FROM messages').pluck().all()).toEqual([
      buildGreeting(language,{brand:event.brand,reasonCode:event.reason_code,codAmount:event.cod_amount})])
    expect(db.prepare('SELECT * FROM first_outreach').get()).toMatchObject({
      conversation_id:id,attempts:2,status:'simulated_sent',simulated_sent_at:new Date(now).toISOString(),
      due_at:new Date(Date.parse(originalAttempt)+1800000).toISOString(),sent_at:null,confirmed_receipt_at:null})
    now+=1800001
    expect(second.store.runDue()[0]?.messages).toHaveLength(1)
    now+=1800001
    expect(second.store.runDue()[0]?.workflow_state).toBe('escalated')
    expect(second.store.runDue()).toEqual([])
  }finally{
    if(db.open)db.close()
    unlinkSync(file)
    rmdirSync(dir)
  }
})
