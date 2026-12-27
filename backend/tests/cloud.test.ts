import {it,expect} from 'vitest';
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
