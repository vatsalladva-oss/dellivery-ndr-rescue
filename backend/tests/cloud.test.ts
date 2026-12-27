import {it,expect,vi} from 'vitest';
import request from 'supertest';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cloud} from '../src/cloud';

const key=()=>randomBytes(32).toString('base64');
function config(dir:string){
  return {NODE_ENV:'production',DATABASE_PATH:join(dir,'cloud-demo.sqlite'),DATA_ENCRYPTION_KEY:key(),
    EVAL_ENCRYPTION_KEY:key(),OPS_PASSWORD:key(),LLM_PROVIDER:'disabled',LLM_MODEL:'gemini-3.5-flash-lite',
    LLM_MAX_RETRIES:'0',EVAL_REQUESTS_PER_MINUTE:'4'};
}

it('rejects missing protection, outbound services and parallel workers before opening storage',async()=>{
  const c=config(tmpdir());
  for(const change of [{OPS_PASSWORD:''},{DATA_ENCRYPTION_KEY:''},{EVAL_ENCRYPTION_KEY:c.DATA_ENCRYPTION_KEY},
    {TMS_API_KEY:'forbidden'},{TMS_POLL_ENABLED:'true'},{LLM_API_KEY:'forbidden'},{WEB_CONCURRENCY:'2'}])
    await expect(cloud({...c,...change})).rejects.toThrow();
});

it('protects mock operations and keeps evaluator contracts closed and bounded',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'ndr-web-'));
  const c=config(dir);
  const {app,db}=await cloud(c);
  try {
    const api=request(app);
    await api.get('/api/ops/mode').expect(200,{demo:true,passwordRequired:true});
    await api.get('/api/ops/dashboard').expect(401);
    for(let i=0;i<10;i++)await api.post('/api/ops/login').send({password:''}).expect(401);
    await api.post('/api/ops/login').send({password:c.OPS_PASSWORD}).expect(429);
    const url='/api/eval/conversations';
    await api.post(url).send({awb:'example',tms_api_key:'fake'}).expect(503);
    await api.post(url+'/'+randomUUID()+'/messages').send({text:'hi'}).expect(503);
    await api.post(url+'/bad/messages').send({text:'hi'}).expect(404);
    await api.post(url).send({text:'x'.repeat(18000)}).expect(413);
    await api.post(url).send({}).expect(429);
    for(const p of ['/.env','/data/cloud-demo.sqlite','/assets/secret.db','/api/unknown'])
      await api.get(p).expect(404);
    const r=await api.get('/health').set('Origin','https://example.invalid').expect(200);
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.body.database.journal_mode).toBe('wal');
  } finally {db.close();rmSync(dir,{recursive:true});}
});

it('retains the synthetic conversation across restarts without retaining access tokens',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'ndr-db-'));
  const c=config(dir);
  let service=await cloud(c);
  try {
    const api=request(service.app);
    const login=await api.post('/api/ops/login').send({password:c.OPS_PASSWORD}).expect(200);
    const header={'X-Ops-Session':login.body.token};
    const start=await api.post('/api/chat/conversations').set(header).send({shipmentId:120}).expect(200);
    const id=start.body.conversation_id;
    await api.post('/api/chat/conversations/'+id+'/messages').set(header).send({text:'talk to a human'}).expect(200);
    service.db.close();
    service=await cloud(c);
    await request(service.app).get('/api/ops/dashboard').set(header).expect(401);
    expect(service.db.prepare('SELECT workflow_state FROM conversations WHERE id=?').pluck().get(id)).toBe('escalated');
    expect(service.db.prepare('SELECT count(*) FROM schema_migrations').pluck().get()).toBe(5);
  } finally {if(service.db.open)service.db.close();rmSync(dir,{recursive:true});}
});

it('isolates interactive reviewer copies and keeps operator access private',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'ndr-review-'));
  const {app,db}=await cloud({...config(dir),REVIEWER_DEMO:'true'});
  try{
    const api=request(app);
    const login=async()=>({'X-Ops-Session':(await api.post('/api/review/ops/login').send({password:''}).expect(200)).body.token});
    const a=await login(),b=await login();
    await api.get('/api/ops/dashboard').set(a).expect(401);
    await api.get('/api/review/ops/dashboard').set(a).expect(200);
    const cid=(await api.post('/api/review/chat/conversations').set(a).send({shipmentId:120}).expect(200)).body.conversation_id;
    await api.get('/api/review/ops/conversations/'+cid+'/messages').set(b).expect(404);
    await api.post('/api/review/ops/logout').set(a).send({}).expect(200);
    await api.get('/api/review/ops/dashboard').set(a).expect(401);
  }finally{db.close();rmSync(dir,{recursive:true});}
},15000);

it('uses the official evaluator contract without any notification dispatch or chat bypass',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'ndr-eval-'));
  vi.useFakeTimers({toFake:['Date']});
  vi.setSystemTime(new Date('2026-12-28T06:00:00Z'));
  const {app,db}=await cloud({...config(dir),EVAL_ENABLED:'true',EVAL_REQUESTS_PER_MINUTE:'30'});
  const shipment={awb:'TEST-1',brand:'Demo',status:'NDR',payment_mode:'COD',cod_amount:100,
    address:{line1:'Example',city:'Demo',pincode:'111111'},next_attempt:null,timeline:[],opted_out:false};
  const send=vi.fn(async (url:URL,init:RequestInit)=>{
    expect(url.origin).toBe('https://d2fx6o52qv8n2b.cloudfront.net');
    expect(init.redirect).toBe('error');
    if(url.pathname==='/v1/ndr')return Response.json({data:[{...shipment,ndr_id:'event-1',status:'open',attempt_no:1,
      attempted_at:new Date().toISOString(),customer:{name:'Demo',phone:'demo',preferred_language:'en'},
      reason_code:'CUSTOMER_UNREACHABLE',items:[]}],page:1,per_page:1,total:1,next_page:null});
    if(init.method==='POST')return Response.json({...shipment,status:'RTO_CONFIRMED'});
    return Response.json(shipment);
  });
  vi.stubGlobal('fetch',send);
  try{
    const api=request(app),root='/api/eval/conversations';
    await api.post('/api/chat/conversations').send({awb:'TEST-1'}).expect(404);
    const start=async (token:string)=>(await api.post(root).send({awb:'TEST-1',tms_api_key:token}).expect(200)).body;
    const msg=(id:string,text:string)=>api.post(root+'/'+id+'/messages').send({text}).expect(200);
    const first=await start('synthetic-one');
    expect(first.messages[0].text).toBeTruthy();
    await msg(first.conversation_id,'cancel');
    expect(send).toHaveBeenCalledTimes(2);
    await msg(first.conversation_id,'yes');
    await msg(first.conversation_id,'yes');
    const second=await start('synthetic-two');
    await msg(second.conversation_id,'STOP');
    expect((await msg(second.conversation_id,'yes')).body.messages).toEqual([]);
    const third=await start('synthetic-three');
    await msg(third.conversation_id,'pay online');
    await msg(third.conversation_id,'yes');
    expect(send.mock.calls.filter(([,i])=>i.method==='POST').map(([u])=>u.pathname)).toEqual(['/v1/shipments/TEST-1/rto']);
    vi.setSystemTime(new Date('2027-02-01T00:00:00Z'));
    await api.post(root).send({awb:'TEST-1',tms_api_key:'synthetic'}).expect(503);
  }finally{vi.useRealTimers();vi.unstubAllGlobals();db.close();rmSync(dir,{recursive:true});}
},15000);
