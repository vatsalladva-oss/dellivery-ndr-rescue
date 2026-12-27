import {openField} from './privacy'
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { HttpError } from './middleware/errorHandler';
import { redactForOps } from './agent/piiRedactor';
import type { Session } from './agent/store';

export const filters = z.object({
  q:z.string().trim().max(100).optional(), page:z.coerce.number().int().min(1).max(100000).default(1),
  brand:z.string().max(100).optional(), reason:z.string().max(100).optional(),
  tms:z.string().max(40).optional(),state:z.string().max(40).optional(),
  status:z.string().max(40).optional(), language:z.string().max(40).optional(),
  from:z.string().date().optional(), to:z.string().date().optional(),
}).strict();
export const missing = () => new HttpError(404,'NOT_FOUND','Record unavailable');
export function mask(text:string,s:Session) {
  return redactForOps(text,{customerName:s.customer_name,customerPhone:s.customer_phone,
    addressLine1:s.address_line1,landmark:s.landmark})
    .replace(/https?:\/\/\S+|(?:\d[ -]?){5,}\d/gi, value =>
      z.string().date().safeParse(value).success ? value : '[masked]');
}

const columns = `n.id,n.awb,n.brand,n.reason_code reason,n.attempt_no attempt,n.cod_amount amount,n.tms_status tms,c.workflow_state state,
  coalesce(c.detected_language,n.preferred_language,'en') language,coalesce(c.workflow_state,n.local_status) status,
  c.id conversation,coalesce(c.updated_at,n.updated_at) activity,n.attempted_at attempted`;
const join = `FROM ndr_shipments n LEFT JOIN conversations c ON c.rowid=(SELECT max(x.rowid)
  FROM conversations x WHERE x.ndr_shipment_id=n.id AND x.tenant_id=n.tenant_id AND x.channel='whatsapp')
  WHERE n.tenant_id=? AND n.source!='eval'`;
const auditCols = `id,awb,action_type action,updated_at time,status,attempt_count attempts,
  CASE WHEN status='dead_letter' THEN 'Outcome uncertain' WHEN status='failed'
  THEN coalesce('TMS HTTP '||response_status,'Request failed') END failure`;

export class OpsRead {
  constructor(readonly db:Database.Database,readonly tenant:string) {}
  private scope(f:z.infer<typeof filters>, inbox=false) {
    const values:(number|string)[]=[this.tenant];
    let where=inbox?' AND conversation IS NOT NULL':'';
    for (const k of ['brand','reason','status','language','tms','state'] as const) {
      if(f[k]) { where+=' AND '+k+'=?'; values.push(f[k]); }
    }
    if(f.q) { where+=' AND (instr(lower(awb),lower(?)) OR instr(lower(brand),lower(?)))';values.push(f.q,f.q); }
    if(f.from) {where+=' AND date(attempted, \'+330 minutes\')>=?';values.push(f.from);}
    if(f.to) {where+=' AND date(attempted, \'+330 minutes\')<=?';values.push(f.to);}
    const sql=' FROM (SELECT '+columns+' '+join+') WHERE 1'+where;
    return {sql,values}
  }
  list(f:z.infer<typeof filters>,inbox=false){
    const {sql,values}=this.scope(f,inbox)
    const total=this.db.prepare('SELECT count(*)'+sql).pluck().get(...values);
    return {total,items:this.db.prepare('SELECT *'+sql+' ORDER BY activity DESC,id DESC LIMIT 20 OFFSET ?')
      .all(...values,(f.page-1)*20)};
  }
  detail(id:number) {
    const row=this.db.prepare('SELECT '+columns+',substr(n.customer_phone,-2) suffix,c.state_json '+join+' AND n.id=?')
      .get(this.tenant,id) as {state_json:string|null;suffix:string;conversation:string|null}|undefined;
    if(!row) throw missing();
    const {state_json,suffix,...data}=row;
    const timeline=this.db.prepare('SELECT event_type event,occurred_at time FROM shipment_timeline_events WHERE tenant_id=? AND ndr_shipment_id=? ORDER BY occurred_at DESC').all(this.tenant,id);
    const audit=this.db.prepare('SELECT '+auditCols+' FROM tms_writeback_audit WHERE tenant_id=? AND ndr_shipment_id=? ORDER BY id DESC').all(this.tenant,id);
    return {...data,customer:'•••• •••• '+suffix,pending:JSON.parse(openField(this.db,'state:'+row.conversation,state_json||'{}')).pendingConfirmation?.actionType??null,timeline,audit};
  }
  audit(page:number) {
    return this.db.prepare('SELECT '+auditCols+' FROM tms_writeback_audit WHERE tenant_id=? ORDER BY id DESC LIMIT 20 OFFSET ?').all(this.tenant,(page-1)*20);
  }
  dashboard(f:z.infer<typeof filters>={page:1}) {
    const {sql:selection,values}=this.scope(f)
    const prefix='WITH selected AS (SELECT id,conversation '+selection+') '
    const inScope=' AND ndr_shipment_id IN (SELECT id FROM selected)'
    const scopedJoin=join+' AND n.id IN (SELECT id FROM selected)'

    const rows=(sql:string)=>this.db.prepare(prefix+sql).all(...values,this.tenant);
    const count=(sql:string)=>Number(this.db.prepare(prefix+sql).pluck().get(...values,this.tenant)??0);
    const chats=" FROM conversations c WHERE tenant_id=? AND channel='whatsapp' AND c.id IN (SELECT conversation FROM selected)";
    const events=" FROM ndr_shipments WHERE tenant_id=? AND source!='eval' AND id IN (SELECT id FROM selected)";
    const actions=" FROM tms_writeback_audit WHERE tenant_id=? AND status='succeeded'"+inScope;
    const contacted=count('SELECT count(DISTINCT n.customer_phone) '+scopedJoin+" AND EXISTS(SELECT 1 FROM messages WHERE conversation_id=c.id AND sender_role IN ('agent','human_ops') AND NOT EXISTS(SELECT 1 FROM first_outreach f WHERE f.message_id=messages.id AND f.status!='simulated_sent'))");
    const replies=count('SELECT count(DISTINCT n.customer_phone) '+scopedJoin+" AND EXISTS(SELECT 1 FROM messages WHERE conversation_id=c.id AND sender_role='customer') AND EXISTS(SELECT 1 FROM messages WHERE conversation_id=c.id AND sender_role IN ('agent','human_ops') AND NOT EXISTS(SELECT 1 FROM first_outreach f WHERE f.message_id=messages.id AND f.status!='simulated_sent'))");
    const durations=this.db.prepare(prefix+"SELECT (julianday(resolved_at)-julianday(started_at))*1440 m"+chats+" AND status='resolved' AND resolved_at IS NOT NULL ORDER BY m").pluck().all(...values,this.tenant) as number[];
    const mid=durations.length/2;
    const provisional=count("SELECT count(DISTINCT ndr_shipment_id)"+actions+" AND action_type IN ('address_update','reattempt','payment_mode')");
    const verified=(action:string)=>Number(this.db.prepare(prefix+"SELECT count(DISTINCT ndr_shipment_id)"+actions+" AND action_type=?").pluck().get(...values,this.tenant,action));
    const total=count('SELECT count(*)'+events),rto=verified('rto');
    return {total,contacted,replies,delivered:null,costPerRescue:null,response:contacted?100*replies/contacted:null,
      resolved:count("SELECT count(*)"+chats+" AND status='resolved'"),
      scheduled:verified('reattempt'),addresses:verified('address_update'),prepaid:verified('payment_mode'),rto,
      escalated:count("SELECT count(*)"+chats+" AND status='escalated'"),
      optouts:count('SELECT count(*) FROM customer_opt_outs WHERE tenant_id=?'+inScope),
      median:mid?(durations[Math.floor(mid)]!+durations[Math.ceil(mid)-1]!)/2:null,
      cost:provisional?count('SELECT sum(cost_inr) FROM llm_usage_logs WHERE tenant_id=?'+inScope)/provisional:null,
      outcomes:rows('SELECT coalesce(outcome,status) name,count(*) value'+chats+' GROUP BY 1 ORDER BY 2 DESC'),
      languages:rows("SELECT coalesce(detected_language,'unknown') name,count(*) value"+chats+' GROUP BY 1'),
      reasons:rows('SELECT reason_code name,count(*) value'+events+' GROUP BY 1 ORDER BY 2 DESC'),
      trend:rows("SELECT date(resolved_at,'+330 minutes') name,count(*) value"+chats+" AND status='resolved' GROUP BY 1 ORDER BY 1"),
      brands:rows("SELECT n.brand name,count(*) total,sum(CASE WHEN c.status='resolved' THEN 1 ELSE 0 END) value "+scopedJoin+" GROUP BY 1 ORDER BY 2 DESC")};
  }
}
