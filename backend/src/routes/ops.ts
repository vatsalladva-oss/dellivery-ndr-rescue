import {seal,openField} from '../privacy';
import { buildGreeting } from '../agent/templates';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import type { RescueAgent } from '../agent/agent';
import { allowed } from '../agent/policy';
import { isOptOutMessage,containsPaymentCredentials,validateReattemptDateAndSlot,violatesNoPromisePolicy,claimsUnverifiedAction } from '../agent/guardrails';
import { SUPPORTED_LANGUAGES } from '../agent/types';
import type { WriteBackService,WriteBackInput } from '../tms/writeback.service';
import { HttpError } from '../middleware/errorHandler';
import { filters, mask, missing, OpsRead } from '../opsRead';

export interface OpsOptions {
  polling?:import('../tms/ingestion.service').NdrIngestionService;
  agent:RescueAgent;
  writer:WriteBackService;
  password?:string;
  demo?:boolean;
  reviewerAvailable?:boolean;
  onDemoLogin?:(token:string)=>void;
}
const id=z.coerce.number().int().positive().safe();
const uuid=z.string().uuid();
const authorization=z.object({authorize:z.literal(true)}).strict();
const text=z.string().trim().min(1).max(2000);
const policy=z.object({
  brand:z.string().trim().min(1).max(100),languages:z.array(z.enum(SUPPORTED_LANGUAGES)).min(1).max(4),
  reattempt:z.boolean(),address:z.boolean(),prepaid:z.boolean(),reminder:z.boolean(),
  sla:z.number().int().min(1).max(30),cost:z.number().positive().max(10000),
}).strict();
const conflict=()=>new HttpError(409,'UNAVAILABLE','Action unavailable in the current state');
const unauthorized=()=>new HttpError(401,'SIGN_IN','Sign in to the operations console');
export function operations({agent,writer,password,demo=false,polling,reviewerAvailable,onDemoLogin}:OpsOptions) {
  const router=Router();
  const store=agent.store;
  const {db,tenant}=store;
  const read=new OpsRead(db,tenant);
  const sessions=new Map<string,number>();
  const digest=(value:string)=>createHash('sha256').update(value).digest();
  const busy=new Set<string>();
  const operator='desk';
  const route=(fn:(req:Request)=>unknown)=>async (req:Request,res:import('express').Response,next:import('express').NextFunction)=>{
    try {res.json(await fn(req));}
    catch(e) {
      next(e instanceof HttpError ? e : e instanceof z.ZodError ?
        new HttpError(400,'INVALID_INPUT','Check the fields and try again') :
        new HttpError(500,'OPERATION_FAILED','Unable to complete the operation'));
    }
  };
  function session(req:Request){
    const key=digest(req.get('X-Ops-Session')??'').toString('hex');
    if((sessions.get(key)??0)<=Date.now()){sessions.delete(key);throw unauthorized();}
    return key;
  }
  function load(req:Request){
    const cid=uuid.parse(req.params.id);
    try {return store.load(cid);} catch {throw missing();}
  }
  const active=(s:ReturnType<typeof load>)=>!store.optedOut(s.customer_phone)&&
    !['resolved','closed','opted_out','executing_action'].includes(s.workflow_state);
  const history=(s:ReturnType<typeof load>)=>{
    const rows=db.prepare('SELECT id,sender_role role,text,created_at time FROM messages WHERE conversation_id=? ORDER BY id')
      .all(s.conversation_id) as {id:number;role:string;text:string;time:string}[];
    return rows.map(m=>({...m,text:mask(openField(db,'message:'+s.conversation_id,m.text),s)}));
  };
  const timeline=(s:ReturnType<typeof load>,event:string)=>db.prepare(`INSERT INTO shipment_timeline_events
    (tenant_id,ndr_shipment_id,awb,event_type,source,occurred_at,created_at) VALUES (?,?,?,?,'ops',?,?)`)
    .run(tenant,s.id,s.awb,event,store.clock().toISOString(),store.clock().toISOString());
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  const protection=demo && password!==undefined ? {passwordRequired:true} : {};
  router.get('/ops/mode',(_req,res)=>res.json({demo,...protection,reviewerAvailable}));
  let failures=0,until=0;
  router.post('/ops/login',route(req=>{
    const input=z.object({password:z.string().max(256)}).strict().parse(req.body);
    if(Date.now()>until){failures=0;until=Date.now()+60000;}
    if(failures>=10)throw new HttpError(429,'WAIT','Wait one minute before trying again');
    const a=digest(input.password),b=digest(password??'');
    if((!demo || protection.passwordRequired) && ((password?.length??0)<16 || !timingSafeEqual(a,b))){failures++;throw unauthorized();}
    for(const [k,v] of sessions)if(v<Date.now())sessions.delete(k);
    const token=randomBytes(32).toString('hex');
    if(sessions.size>=256)throw new HttpError(429,'WAIT','Session capacity reached');
    sessions.set(digest(token).toString('hex'),Date.now()+8*3600000);
    if(demo)onDemoLogin?.(token);
    return {token,demo,...protection};
  }));
  router.use('/ops',(req,_res,next)=>{session(req);next();});
  router.post('/ops/logout',route(req=>({ok:sessions.delete(session(req))})));
  router.get('/ops/polling',route(()=>{
    const p=polling?.getStatus()
    const queue=db.prepare(`SELECT count(*) total, count(*) FILTER (WHERE status='queued') queued,
      count(*) FILTER (WHERE status='simulated_sent') simulated,
      count(*) FILTER (WHERE status='failed') failed,
      count(*) FILTER (WHERE status!='cancelled' AND coalesce(simulated_sent_at,?)>due_at) late
      FROM first_outreach WHERE tenant_id=?`).get(store.clock().toISOString(),tenant)
    return {enabled:p?.enabled??false,running:p?.isRunning??false,last:p?.lastRun?.status??'none',
      page:p?.lastSuccessfulPage??0,finished:p?.lastRun?.finishedAt??null,queue}
  }))
  router.get('/ops/dashboard',route(req=>read.dashboard(filters.parse(req.query))));
  router.get('/ops/shipments',route(req=>read.list(filters.parse(req.query))));
  router.get('/ops/shipments/:id',route(req=>read.detail(id.parse(req.params.id))));
  router.get('/ops/conversations',route(req=>read.list(filters.parse(req.query),true)));
  router.get('/ops/conversations/:id/messages',route(req=>history(load(req))));
  for(const action of ['takeover','release','reply']){
    router.post('/ops/conversations/:id/'+action,route(req=>store.atomic(()=>{
      const s=load(req),cid=s.conversation_id;
      if(!active(s) && !(action==='takeover' && s.workflow_state==='executing_action'
        && !store.optedOut(s.customer_phone)))throw conflict();
      if(action==='reply'){
        const body=z.object({text}).strict().parse(req.body);
        if(s.workflow_state!=='human_takeover'||containsPaymentCredentials(body.text)||
          violatesNoPromisePolicy(body.text)||claimsUnverifiedAction(body.text))throw conflict();
        db.prepare("INSERT INTO messages(conversation_id,sender_role,text,created_at) VALUES (?,'human_ops',?,?)")
          .run(cid,seal(db,'message:'+cid,mask(body.text,s)),store.clock().toISOString());
        store.save(s,'human_takeover');
      } else {
        z.object({}).strict().parse(req.body);
        if(action==='takeover')agent.takeOver(cid,operator);
        else if(s.workflow_state==='human_takeover')agent.resume(cid,operator);
        else throw conflict();
      }
      timeline(s,'ops_'+action);
      return {ok:true};
    })));
  }
  router.get('/ops/audit',route(req=>read.audit(filters.parse(req.query).page)));
  router.post('/ops/audit/:id/retry',route(async req=>{
    authorization.parse(req.body);
    const auditId=id.parse(req.params.id);
    const row=db.prepare(`SELECT a.action_type action,a.conversation_id cid,a.request_payload_json payload,k.idempotency_key idem,
      a.ndr_shipment_id sid,a.awb FROM tms_writeback_audit a JOIN idempotency_keys k
      ON k.id=a.idempotency_key_id AND k.tenant_id=a.tenant_id
      WHERE a.tenant_id=? AND a.id=? AND a.status IN ('failed','dead_letter') AND k.status!='succeeded'
      AND NOT EXISTS(SELECT 1 FROM tms_writeback_audit b WHERE b.tenant_id=a.tenant_id
        AND b.ndr_shipment_id=a.ndr_shipment_id AND b.id>a.id)`).get(tenant,auditId) as
      {action:WriteBackInput['actionType'];cid:string;idem:string;payload:string;sid:number;awb:string}|undefined;
    if(!row?.cid)throw conflict();
    const {cid,action}=row;
    const payload=JSON.parse(openField(db,'request:'+tenant+':'+row.idem,row.payload));
    const canDispatch=()=>{
      const s=store.load(cid);
      return s.id===row.sid && s.awb===row.awb && (action==='opt_out'?s.workflow_state==='opted_out':
        s.workflow_state==='escalated' && active(s) && allowed(db,tenant,s,action) &&
        (action!=='reattempt'||validateReattemptDateAndSlot(payload.date,payload.slot,store.clock()).valid));
    };
    if(busy.has(cid)||!canDispatch())throw conflict();
    busy.add(cid);
    try {
      const result=await writer.execute({tenantId:tenant,ndrShipmentId:row.sid,conversationId:cid,
        awb:row.awb,actionType:action,payload,retryAuditId:auditId,canDispatch});
      if(!result.response||result.status==='escalated_human_review')throw conflict();
      store.atomic(()=>{
        const s=store.load(cid);
        if(s.workflow_state==='escalated')store.save(s,'resolved',undefined,action==='payment_mode'?'prepaid':action);
        timeline(s,'ops_verified_retry');
      });
      return {ok:true};
    } finally {busy.delete(cid);}
  }));
  router.get('/ops/brands',route(()=>db.prepare(`SELECT b.brand,coalesce(p.languages,'en,hi,hinglish,ta') languages,
    coalesce(p.allow_reattempt,1) reattempt,coalesce(p.allow_address_update,1) address,
    coalesce(p.allow_cod_to_prepaid,1) prepaid,coalesce(p.max_reminders,1) reminder,
    coalesce(p.sla_minutes,30) sla,coalesce(p.cost_alert_threshold_inr,10) cost
    FROM (SELECT DISTINCT brand FROM ndr_shipments WHERE tenant_id=? AND source!='eval'
    UNION SELECT brand_name FROM brand_configurations WHERE tenant_id=?) b
    LEFT JOIN brand_configurations p ON p.tenant_id=? AND p.brand_name=b.brand ORDER BY b.brand`).all(tenant,tenant,tenant)));
  router.put('/ops/brands',route(req=>{
    const p=policy.parse(req.body),now=store.clock().toISOString();
    db.prepare(`INSERT INTO brand_configurations(tenant_id,brand_name,languages,allow_reattempt,
      allow_address_update,allow_cod_to_prepaid,max_reminders,sla_minutes,cost_alert_threshold_inr,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id,brand_name) DO UPDATE SET languages=excluded.languages,
      allow_reattempt=excluded.allow_reattempt,allow_address_update=excluded.allow_address_update,
      allow_cod_to_prepaid=excluded.allow_cod_to_prepaid,max_reminders=excluded.max_reminders,
      sla_minutes=excluded.sla_minutes,cost_alert_threshold_inr=excluded.cost_alert_threshold_inr,updated_at=excluded.updated_at`)
      .run(tenant,p.brand,p.languages.join(','),+p.reattempt,+p.address,+p.prepaid,+p.reminder,p.sla,p.cost,now,now);
    return {ok:true};
  }));
  // Ops sessions select the server-bound agent. Other requests continue to the Phase 7 router.
  router.use('/chat',(req,_res,next)=>{if(!req.get('X-Ops-Session'))return next('router');session(req);next();});
  router.post('/chat/conversations',route(req=>{
    const input=z.object({shipmentId:id}).strict().parse(req.body);
    read.detail(input.shipmentId);
    const turn=agent.start(input.shipmentId);
    return {conversation_id:turn.conversation_id,messages:history(store.load(turn.conversation_id))};
  }));
  router.post('/chat/conversations/:id/messages',route(async req=>{
    const {text:body,authorize}=z.object({text,authorize:z.boolean().optional()}).strict().parse(req.body);
    if(!demo&&!authorize)throw new HttpError(403,'AUTHORIZATION_REQUIRED','Approve live TMS access before sending');
    const s=load(req),cid=s.conversation_id;
    const lock=isOptOutMessage(body)?cid+':stop':cid;
    if(busy.has(lock)||busy.has(cid+':stop'))throw conflict();
    busy.add(lock);
    try {
      const turn=await agent.receive(cid,body);
      return {messages:turn.messages.map(m=>({text:mask(m.text,s)}))};
    } finally {busy.delete(lock);}
  }));
  router.post('/chat/conversations/:id/reset',route(req=>store.atomic(()=>{
    z.object({}).strict().parse(req.body);
    const s=load(req);
    if(!active(s)||busy.has(s.conversation_id)||s.workflow_state==='human_takeover'||
       db.prepare('SELECT 1 FROM tms_writeback_audit WHERE conversation_id=?').get(s.conversation_id))throw conflict();
    s.data.pendingConfirmation=null;
    s.data.draft={};
    s.data.turnCount++;
    delete s.data.lastIntent;
    delete s.data.refusalClarified;
    store.save(s,'awaiting_customer',buildGreeting(s.data.language,{brand:s.brand,reasonCode:s.reason_code,codAmount:s.cod_amount}));
    timeline(s,'simulator_reset');
    return {ok:true};
  })));
  return router;
}
