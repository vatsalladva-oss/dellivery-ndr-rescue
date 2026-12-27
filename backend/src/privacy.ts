import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import type Database from 'better-sqlite3'
type Db=Database.Database
const keys=new WeakMap<Db,Buffer>()
const prefix='sealed:v1:'
export function configurePrivacy(db:Db,encoded:string){
  const key=Buffer.from(encoded,'base64')
  if(key.length!==32||key.toString('base64')!==encoded)throw Error('Invalid DATA_ENCRYPTION_KEY')
  const previous=keys.get(db)
  db.transaction(()=>{
    db.exec('CREATE TABLE IF NOT EXISTS field_key_check (id INTEGER PRIMARY KEY CHECK(id=1), proof TEXT NOT NULL)')
    const proof=db.prepare('SELECT proof FROM field_key_check WHERE id=1').pluck().get() as string|undefined
    keys.set(db,key)
    try {
      if(proof===undefined){
        db.prepare('INSERT INTO field_key_check VALUES (1,?)').run(seal(db,'key-check','active'))
      }else if(!proof.startsWith(prefix)||openField(db,'key-check',proof)!=='active')throw Error()
    }catch{
      if(previous)keys.set(db,previous)
      else keys.delete(db)
      throw Error('Data key verification failed')
    }
  }).immediate()
}
export function requirePrivacyKey(db:Db){
  if(!keys.has(db)&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='field_key_check'").get())
    throw Error('Missing DATA_ENCRYPTION_KEY')
}
export function seal(db:Db,scope:string,value:string){
  const key=keys.get(db)
  if(!key)return value
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(Buffer.from(scope))
  const body=Buffer.concat([cipher.update(value,'utf8'),cipher.final()])
  return prefix+Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64')
}
export function openField(db:Db,scope:string,value:string){
  if(!value.startsWith(prefix))return value // legacy rows
  const key=keys.get(db)
  if(!key)throw Error('Missing data key')
  const raw=Buffer.from(value.slice(prefix.length),'base64')
  const cipher=createDecipheriv('aes-256-gcm',key,raw.subarray(0,12))
  cipher.setAAD(Buffer.from(scope))
  cipher.setAuthTag(raw.subarray(12,28))
  return Buffer.concat([cipher.update(raw.subarray(28)),cipher.final()]).toString('utf8')
}
// Retain IDs for deduplication and foreign keys. Never delete state, audit or key records.
export function expireMessageText(db:Db,days:number,now=new Date()){
  if(!Number.isInteger(days)||days<1||days>3650)return 0
  const before=new Date(now.getTime()-days*86400000).toISOString()
  return db.prepare(`UPDATE messages SET text='[EXPIRED]' WHERE text!='[EXPIRED]' AND conversation_id IN (
    SELECT c.id FROM conversations c WHERE c.status IN ('closed','resolved','opted_out')
    AND c.updated_at<? AND NOT EXISTS (SELECT 1 FROM tms_writeback_audit a
      WHERE a.tenant_id=c.tenant_id AND a.ndr_shipment_id=c.ndr_shipment_id AND a.status!='succeeded')
    AND NOT EXISTS (SELECT 1 FROM idempotency_keys k WHERE k.tenant_id=c.tenant_id AND k.awb=c.awb AND k.status!='succeeded')
    AND NOT EXISTS (SELECT 1 FROM customer_opt_outs o WHERE o.conversation_id=c.id AND o.tms_synced=0)
    AND NOT EXISTS (SELECT 1 FROM first_outreach f WHERE f.conversation_id=c.id AND f.status='queued')
  )`).run(before).changes
}
