import {openField} from './privacy'
import { ConversationStore } from './agent/store'
import { phoneKey } from './utils/phone'
import { normalizePreferredLanguage } from './agent/language'

// Simulation has no recipient, network client or real delivery capability.
export interface MessagingAdapter {
  readonly name:'simulated_whatsapp'
  send(message:{id:number,text:string}):'simulated_sent'
}
export const simulatedWhatsApp:MessagingAdapter={
  name:'simulated_whatsapp',send:()=> 'simulated_sent'
}
type Job={conversation_id:string,message_id:number,text:string,attempts:number}
export class FirstOutreach {
  constructor(private store:ConversationStore,private adapter:MessagingAdapter=simulatedWhatsApp){
    if(adapter.name!=='simulated_whatsapp'||(adapter!==simulatedWhatsApp&&process.env.NODE_ENV!=='test'))throw Error('External delivery disabled')
  }
  // Called inside the same transaction as the new NDR, never on replay.
  enqueue(id:number,tenant:string){
    const {db,clock}=this.store
    if(tenant!==this.store.tenant||this.store.channel!=='whatsapp')throw Error('Wrong outreach scope')
    const n=db.prepare(`SELECT n.*,coalesce(b.sla_minutes,30) sla,b.languages
      FROM ndr_shipments n LEFT JOIN brand_configurations b
      ON b.tenant_id=n.tenant_id AND b.brand_name=n.brand
      WHERE n.id=? AND n.tenant_id=? AND n.source='poll' AND n.local_status='open'
      AND n.payment_mode='COD' AND coalesce(n.tms_status,'open')='open'
      AND NOT EXISTS(SELECT 1 FROM conversations c WHERE c.tenant_id=n.tenant_id AND
        (c.ndr_shipment_id=n.id OR (c.awb=n.awb AND c.status NOT IN ('closed','resolved','opted_out'))))`)
      .get(id,tenant) as {customer_phone:string,attempted_at:string,sla:number,languages:string|null,preferred_language:string|null}|undefined
    if(!n||!/^[6-9]\d{9}$/.test(phoneKey(n.customer_phone))||this.store.optedOut(n.customer_phone))return
    if(n.languages&&!n.languages.split(',').includes(normalizePreferredLanguage(n.preferred_language)))return
    const attempted=Date.parse(n.attempted_at)
    if(!Number.isFinite(attempted)||attempted>+clock())return
    const turn=this.store.start(id)
    if(!turn.messages.length)return
    const now=clock().toISOString(),due=new Date(attempted+Math.min(30,n.sla)*60000).toISOString()
    db.prepare(`INSERT INTO first_outreach(tenant_id,ndr_shipment_id,conversation_id,message_id,adapter,status,created_at,queued_at,due_at,next_attempt)
      SELECT ?,?,?,id,?,'queued',created_at,?,?,? FROM messages WHERE conversation_id=? AND sender_role='agent' ORDER BY id LIMIT 1`)
      .run(tenant,id,turn.conversation_id,this.adapter.name,now,due,now,turn.conversation_id)
  }

  drain(){
    const {db,tenant,clock}=this.store
    const now=clock()
    return this.store.atomic(()=>{
      const jobs=db.prepare(`SELECT f.*,m.text FROM first_outreach f JOIN messages m ON m.id=f.message_id
         WHERE f.tenant_id=? AND f.status='queued' AND f.next_attempt<=? ORDER BY f.due_at LIMIT 100`)
        .all(tenant,now.toISOString()) as Job[]
      for(const j of jobs){
        const s=this.store.load(j.conversation_id)
        const eligible=db.prepare(`SELECT 1 FROM ndr_shipments n LEFT JOIN brand_configurations b
          ON b.tenant_id=n.tenant_id AND b.brand_name=n.brand
          WHERE n.id=? AND n.tenant_id=? AND n.payment_mode='COD' AND coalesce(n.tms_status,'open')='open'
          AND (b.languages IS NULL OR instr(','||b.languages||',',','||?||',')>0)`).get(s.id,tenant,s.data.language)
        if(!eligible||s.workflow_state!=='awaiting_customer'||s.data.turnCount||this.store.optedOut(s.customer_phone)){
          db.prepare("UPDATE first_outreach SET status='cancelled' WHERE message_id=?").run(j.message_id)
          db.prepare("UPDATE reminders SET status='cancelled' WHERE conversation_id=? AND status='scheduled'").run(j.conversation_id)
          continue
        }
        let status:string
        try{status=this.adapter.send({id:j.message_id,text:openField(db,'message:'+j.conversation_id,j.text)})}
        catch{status=j.attempts>=4?'failed':'queued'}
        db.prepare(`UPDATE first_outreach SET status=?,attempts=attempts+1,next_attempt=?,simulated_sent_at=? WHERE message_id=?`)
          .run(status,new Date(+now+30000*2**j.attempts).toISOString(),status==='simulated_sent'?now.toISOString():null,j.message_id)
        if(status==='failed')this.store.save(s,'escalated')
        if(status==='simulated_sent')db.prepare("UPDATE reminders SET scheduled_for=? WHERE conversation_id=? AND status='scheduled'")
          .run(new Date(+now+this.store.delayMs).toISOString(),j.conversation_id)
      }
      return jobs.length
    })
  }
}
