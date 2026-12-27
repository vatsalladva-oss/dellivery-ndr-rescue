import { FirstOutreach } from './firstOutreach';
import Database from 'better-sqlite3';
import { RescueAgent } from './agent/agent';
import { ConversationStore } from './agent/store';
import { createApp } from './app';
import { runMigrations } from './db/migrate';
import { TmsClient } from './tms/client';
import { NdrIngestionService } from './tms/ingestion.service';
import { TmsRateLimiter } from './tms/rateLimiter';
import { WriteBackService } from './tms/writeback.service';
import { createLogger } from './utils/logger';
import { addDaysToDateString, getDateDayOfWeek, getIstDateString } from './agent/guardrails';

export function sandbox(db:Database.Database, tenantId='demo') {
  const logger=createLogger('error');
  const address={line1:'Example building',city:'Demo City',pincode:'111111'};
  let fail=false, instant=Date.now();
  const tmsClient=new TmsClient({
    baseUrl:'https://example.invalid',apiKey:'demo-only',logger,maxRetries:0,
    rateLimiter:new TmsRateLimiter({maxRequestsPerMinute:30,now:()=>instant+=61000}),
    fetchImpl:async (input,init)=>{
      const path=new URL(String(input)).pathname.split('/');
      const awb=path[3],action=path[4];
      if(path[2]==='pincodes')return Response.json({pincode:awb,valid:true,serviceable:awb!=='000000'});
      if(fail)return Response.json({}, {status:503});
      const body=JSON.parse(String(init?.body??'{}'));
      return Response.json({awb,status:action==='reattempt'?'REATTEMPT_SCHEDULED':action==='rto'?'RTO_CONFIRMED':'NDR',
        address:action==='address'?body:address,next_attempt:action==='reattempt'?body:null,
        payment_mode:action==='payment-mode'?'PREPAID_PENDING':'COD',payment_link:action==='payment-mode'?'https://example.invalid/demo':null,
        opted_out:action==='opt-out'});
    }
  });
  const writer=new WriteBackService({db,tmsClient,logger});
  let time:Date|undefined;
  const store=new ConversationStore(db,tenantId,()=>time??new Date());
  const agent=new RescueAgent(store,{writer});
  const outreach=new FirstOutreach(store);
  const ingestion=new NdrIngestionService({db,tenantId,tmsClient,logger,outreach});
  function seed(i:number,automate=false){
    const awb='DLV'+(74002100+i);
    ingestion.persistPage([{awb,ndr_id:'demo-'+i,brand:['Northstar','Bloom & Co','Daybreak','Urban Loom','Forma'][i%5]!,
      reason_code:['CUSTOMER_UNREACHABLE','ADDRESS_ISSUE','COD_NOT_READY','CUSTOMER_REFUSED','FUTURE_DELIVERY_REQUESTED','CUSTOMER_UNREACHABLE','ADDRESS_ISSUE'][i%7]!,
      attempt_no:i%3+1,attempted_at:store.clock().toISOString(),payment_mode:'COD',cod_amount:499+i*21,
      customer:{name:'Demo Recipient',phone:automate?'9000000126':'demo-'+i,preferred_language:['en','hi','en','hinglish','ta','hi'][i%6]!},address,items:[]}],'poll',automate);
    if(automate)outreach.drain();
    return Number(db.prepare('SELECT id FROM ndr_shipments WHERE tenant_id=? AND awb=?').pluck().get(tenantId,awb));
  }
  return {agent,writer,seed,fail:(v:boolean)=>{fail=v;},clock:(v?:Date)=>{time=v;}};
}

async function main(){
  const db=new Database(':memory:');
  runMigrations(db);
  const demo=sandbox(db);
  await seedDemo(demo);
  const app=createApp({db,logger:createLogger('error'),ops:{...demo,demo:true}});
  app.listen(3100,'127.0.0.1',()=>console.log('Local demo API ready on 127.0.0.1:3100'));
}

export async function seedDemo(demo:ReturnType<typeof sandbox>){
  const now=Date.now();
  for(let i=1;i<=126;i++){
    const start=new Date(now-((126-i)*158+90)*60000);
    demo.clock(start);
    const sid=demo.seed(i,i===126);
    if(i===126){
      const chat=demo.agent.start(sid);
      await demo.agent.receive(chat.conversation_id,'tomorrow morning');
      continue;
    }
    if(i>117||i%13===0)continue;
    const cid=demo.agent.start(sid).conversation_id;
    demo.clock(new Date(+start+(13+i%67)*60000));
    const date=getIstDateString(start);
    const when=getDateDayOfWeek(date)===0?addDaysToDateString(date,1):date;
    const flow=(i*7+Math.floor(i/8))%12;
    if(flow===0)continue;
    if(flow===1){await demo.agent.receive(cid,'talk to a human');continue;}
    if(flow===2){await demo.agent.receive(cid,'pay online');continue;}
    if(flow===3){await demo.agent.receive(cid,'STOP');continue;}
    const msg=flow===4?'cancel':flow===5?'pay online':flow<8?'Flat 1, near Example, 111111':when+' morning';
    await demo.agent.receive(cid,msg);
    demo.fail(i%19===0);
    await demo.agent.receive(cid,'yes');
    demo.fail(false);
  }
  demo.clock();
}
if(require.main===module)void main();
