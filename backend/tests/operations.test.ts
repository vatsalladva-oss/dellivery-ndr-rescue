import Database from 'better-sqlite3';
import request from 'supertest';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {configurePrivacy,expireMessageText} from '../src/privacy';
import {randomBytes} from 'node:crypto';
import {runMigrations} from '../src/db/migrate';
import {sandbox} from '../src/demo';
import {createApp} from '../src/app';
import {createLogger} from '../src/utils/logger';
import {randomUUID} from 'node:crypto';

let db:Database.Database,app:ReturnType<typeof createApp>,demo:ReturnType<typeof sandbox>,token:string,sid:number;
const get=(url:string)=>request(app).get('/api/ops/'+url).set('X-Ops-Session',token);
const post=(url:string,body={})=>request(app).post('/api/'+url).set('X-Ops-Session',token).send(body);
async function begin(){return (await post('chat/conversations',{shipmentId:sid}).expect(200)).body.conversation_id;}
beforeEach(async()=>{
  db=new Database(':memory:');runMigrations(db);
  demo=sandbox(db);sid=demo.seed(1);
  const password=randomUUID();
  app=createApp({db,logger:createLogger('error'),ops:{...demo,password}});
  token=(await request(app).post('/api/ops/login').send({password}).expect(200)).body.token;
});
afterEach(()=>db.close());
it('expires operations sessions and rejects a stale session token',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+8*3600000+1)
  try{await get('dashboard').expect(401)}finally{clock.mockRestore()}
})
it('reuses encrypted retry evidence and skips unresolved records during cleanup',async()=>{
  configurePrivacy(db,randomBytes(32).toString('base64'))
  const cid=await begin()
  demo.fail(true)
  await demo.agent.receive(cid,'pay online')
  await demo.agent.receive(cid,'yes')
  const [a]=(await get('audit')).body
  expect(a.status).toBe('dead_letter')
  const snapshot=new Database(db.serialize())
  try{
    snapshot.exec("UPDATE conversations SET status='closed',updated_at='2000-01-01'")
    expect(expireMessageText(snapshot,1)).toBe(0)
  }finally{snapshot.close()}
  demo.fail(false)
  await post('ops/audit/'+a.id+'/retry',{authorize:true}).expect(200)
  await post('ops/audit/'+a.id+'/retry',{authorize:true}).expect(409)
  expect(db.prepare('SELECT count(*) FROM idempotency_keys').pluck().get()).toBe(1)
})
it('keeps evaluator actions and excluded shipments out of every dashboard aggregate',async()=>{
  const cid=await begin()
  await demo.agent.receive(cid,'pay online')
  await demo.agent.receive(cid,'yes')
  expect((await get('dashboard')).body.prepaid).toBe(1)
  for(const query of ['brand=Absent','state=human_takeover','tms=Absent','from=2099-01-01','to=2000-01-01']){
    expect((await get('dashboard?'+query)).body).toMatchObject({total:0,contacted:0,prepaid:0,median:null,cost:null,response:null,brands:[],trend:[],outcomes:[],reasons:[]})
  }
  db.exec("UPDATE ndr_shipments SET source='eval'")
  expect((await get('dashboard')).body).toMatchObject({total:0,prepaid:0,resolved:0,delivered:null,costPerRescue:null})
})
it('limits login failures and denies credentialed cross-origin access',async()=>{
  for(let i=0;i<10;i++)await request(app).post('/api/ops/login').send({password:'wrong'}).expect(401)
  await request(app).post('/api/ops/login').send({password:'wrong'}).expect(429)
  const r=await request(app).get('/api/ops/dashboard').set('Origin','https://example.invalid').expect(401)
  expect(r.headers['access-control-allow-origin']).toBeUndefined()
  expect(r.headers['x-frame-options']).toBe('DENY')
})
it('requires a valid session and revokes logout',async()=>{
  await request(app).get('/api/ops/dashboard').expect(401);
  await request(app).post('/api/ops/login').send({password:'invalid'}).expect(401);
  await post('ops/logout');await get('dashboard').expect(401);
});
it('isolates shipments, messages and audit by tenant',async()=>{
  const other=sandbox(db,'other'),id=other.seed(3),c=other.agent.start(id);
  await other.agent.receive(c.conversation_id,'STOP');
  await get('shipments/'+id).expect(404);
  await get('conversations/'+c.conversation_id+'/messages').expect(404);
  expect((await get('audit')).body).toEqual([]);
  expect((await get('dashboard')).body.total).toBe(1);
});
it('filters, paginates and masks shipment details',async()=>{
  for(let i=2;i<=25;i++)demo.seed(i);
  expect((await get('shipments?page=2')).body.items).toHaveLength(5);
  expect((await get('shipments?q=74002101&language=hi&reason=ADDRESS_ISSUE&from=2000-01-01')).body.total).toBe(1);
  expect((await get('shipments/'+sid)).text).not.toMatch(/Demo Recipient|Example building|demo-1|state_json/);
  await get('shipments?page=-1').expect(400);
});
it('suspends automation, accepts masked manual replies, then resumes',async()=>{
  const cid=await begin(),path='ops/conversations/'+cid,turn='chat/conversations/'+cid+'/messages';
  await post(path+'/reply',{text:'Hi'}).expect(409);
  await post(path+'/takeover').expect(200);
  await post(turn,{text:'cancel'}).expect(403);
  expect((await post(turn,{text:'cancel',authorize:true})).body.messages).toEqual([]);
  await post(path+'/reply',{text:'Hello Demo Recipient'}).expect(200);
  const history=await get('conversations/'+cid+'/messages');
  expect(history.text).not.toContain('Demo Recipient');
  expect(history.body.at(-1).role).toBe('human_ops');
  await post(path+'/release').expect(200);
  expect((await post(turn,{text:'pay online',authorize:true})).body.messages).toHaveLength(1);
});
it('calculates actual outcomes, response rate and median',async()=>{
  demo.clock(new Date('2026-01-01T08:00Z'));const cid=await begin();
  demo.clock(new Date('2026-01-01T08:45Z'));
  for(const text of ['pay online','yes'])await post('chat/conversations/'+cid+'/messages',{text,authorize:true}).expect(200);
  const {body}=await get('dashboard');
  expect(body).toMatchObject({prepaid:1,scheduled:0,resolved:1,response:100,contacted:1});
  expect(body.median).toBeCloseTo(45);
  expect((await get('audit')).text).not.toMatch(/payload|idempotency|example.invalid/);
});
it('retries an uncertain action on its original key exactly once',async()=>{
  const cid=await begin();demo.fail(true);
  await demo.agent.receive(cid,'pay online');await demo.agent.receive(cid,'yes');
  demo.fail(false);
  const [a]=(await get('audit')).body;
  expect(a.status).toBe('dead_letter');
  await post('ops/audit/'+a.id+'/retry',{authorize:true}).expect(200);
  await post('ops/audit/'+a.id+'/retry',{authorize:true}).expect(409);
  expect(db.prepare('SELECT count(*) FROM idempotency_keys').pluck().get()).toBe(1);
});
it('enforces brand restrictions and protects opt-outs from reset',async()=>{
  const cid=await begin();
  await request(app).put('/api/ops/brands').set('X-Ops-Session',token).send({brand:'Bloom & Co',
    languages:['en','hi'],reattempt:true,address:true,prepaid:false,reminder:false,sla:25,cost:8}).expect(200);
  expect((await demo.agent.receive(cid,'pay online')).workflow_state).toBe('escalated');
  await demo.agent.receive(cid,'STOP');await post('chat/conversations/'+cid+'/reset').expect(409);
});

it('keeps ISO delivery dates legible and masks contact numbers',async()=>{
  const cid=await begin();
  await demo.agent.receive(cid,'2026-12-25 morning');
  await demo.agent.receive(cid,'9000000000');
  const res=await get('conversations/'+cid+'/messages').expect(200);
  expect(res.text).toContain('2026-12-25');
  expect(res.text).not.toContain('9000000000');
});
it('resets only an open chat and preserves its history and shipment',async()=>{
  const cid=await begin();
  await demo.agent.receive(cid,'pay online');
  await post('chat/conversations/'+cid+'/reset').expect(200);
  expect(demo.agent.store.load(cid).data.pendingConfirmation).toBeNull();
  expect((await get('conversations/'+cid+'/messages')).body.length).toBeGreaterThan(2);
  expect((await get('shipments/'+sid)).body.conversation).toBe(cid);
});
