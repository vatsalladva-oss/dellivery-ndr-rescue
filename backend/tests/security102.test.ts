import {it,expect,vi} from 'vitest'
import {randomBytes,randomUUID} from 'node:crypto'
import Database from 'better-sqlite3'
import request from 'supertest'
import {createApp} from '../src/app'
import {loadConfig} from '../src/config/env'
import {TmsClient} from '../src/tms/client'
import {TmsRateLimiter} from '../src/tms/rateLimiter'
import {sandboxOrigin} from '../src/tms/origin'
import {configurePrivacy,seal,openField,requirePrivacyKey} from '../src/privacy'
import {createLogger} from '../src/utils/logger'
import {FirstOutreach} from '../src/firstOutreach'
import {ConversationStore} from '../src/agent/store'

const logger=createLogger('error')
const opts={apiKey:'private-sentinel',logger,rateLimiter:new TmsRateLimiter({maxRequestsPerMinute:25}),maxRetries:0}
for(const baseUrl of [sandboxOrigin.replace('https:','http:'),sandboxOrigin+':8443',sandboxOrigin+'.invalid',sandboxOrigin+'/path',sandboxOrigin+'?q=x',sandboxOrigin.replace('://','://test@'),'https://example.invalid','https://localhost']){
  it('rejects live origin '+baseUrl,()=>{
    expect(()=>loadConfig({TMS_BASE_URL:baseUrl})).toThrow()
    expect(()=>new TmsClient({...opts,baseUrl})).toThrow()
  })
}
it('allows only the approved URL, never follows redirects with credentials',async()=>{
 const fetchImpl=vi.fn(async(url:unknown,init?:RequestInit)=>{
   expect(new URL(String(url)).origin).toBe(sandboxOrigin)
   expect(init?.redirect).toBe('error')
   return new Response(null,{status:307,headers:{location:'https://example.invalid/'}})
 })
 const client=new TmsClient({...opts,baseUrl:sandboxOrigin+'/',fetchImpl})
 await expect(client.getShipment('test')).rejects.toThrow()
 expect(fetchImpl).toHaveBeenCalledTimes(1)
 expect(fetchImpl.mock.calls[0]![1]?.redirect).toBe('error')
})
it('keeps private data out of nested error and retry diagnostics',async()=>{
 const sink=vi.spyOn(process.stderr,'write').mockImplementation(()=>true)
 try{
  const id=randomUUID()
  logger.error('failure',{nested:{error:new Error('private-sentinel '+id),payload:{line1:'private-sentinel'},detail:id,session:id}})
  expect(JSON.stringify(sink.mock.calls)).not.toContain(id)
  expect(JSON.stringify(sink.mock.calls)).not.toContain('private-sentinel')
  const warn=vi.fn()
  const client=new TmsClient({...opts,logger:{...logger,warn},baseUrl:sandboxOrigin,fetchImpl:async()=>new Response('{}',{status:503}),maxRetries:1,sleep:async()=>{}})
  await expect(client.getShipment('private-sentinel')).rejects.toThrow()
  expect(warn).toHaveBeenCalled()
  expect(JSON.stringify(warn.mock.calls)).not.toContain('private-sentinel')
 }finally{sink.mockRestore()}
})
it('enforces key and field binding on an isolated database copy',()=>{
 const db=new Database(':memory:')
 const key=randomBytes(32).toString('base64')
 configurePrivacy(db,key)
 const copy=new Database(db.serialize())
 try{
  expect(()=>requirePrivacyKey(copy)).toThrow()
  expect(()=>configurePrivacy(copy,randomBytes(32).toString('base64'))).toThrow()
  configurePrivacy(copy,key)
  const text=seal(db,'scope','sentinel')
  expect(openField(copy,'scope',text)).toBe('sentinel')
  expect(()=>openField(copy,'other',text)).toThrow()
  expect(()=>openField(copy,'scope',text.slice(0,-5))).toThrow()
 }finally{copy.close();db.close()}
})
it('limits requests before parsing or logging a capability',async()=>{
 const db=new Database(':memory:')
 try{
  const info=vi.fn()
  const api=request(createApp({db,logger:{...logger,info},evalRpm:2}))
  const id=randomUUID()
  await api.post('/api/eval/conversations/'+id+'/messages').send({text:'a'}).expect(404)
  await api.post('/api/eval/conversations').send({text:'a'.repeat(17000)}).expect(413)
  await api.post('/api/eval/conversations').send({}).expect(429)
  expect(JSON.stringify(info.mock.calls)).not.toContain(id)
 }finally{db.close()}
})
it('fails closed for outbound adapters and multiple workers',()=>{
 expect(()=>loadConfig({OUTBOUND_MESSAGING:'enabled'})).toThrow()
 expect(()=>loadConfig({WEB_CONCURRENCY:'2'})).toThrow()
 expect(()=>new FirstOutreach({} as ConversationStore,{name:'sms' as never,send:vi.fn()})).toThrow()
})
