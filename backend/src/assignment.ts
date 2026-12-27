import Database from 'better-sqlite3';
import {createHash} from 'node:crypto';
import type {RequestHandler} from 'express';
import {runMigrations} from './db/migrate';
import {sandbox,seedDemo} from './demo';
import {operations} from './routes/ops';
import {sandboxOrigin} from './tms/origin';

export const windowEnd=Date.parse('2027-02-01T00:00:00+05:30');

// Reject notification-sensitive actions before any network dispatch, including retries.
export const officialTransport:typeof fetch=async(input,init)=>{
  const u=new URL(String(input));
  const allowed=init?.method==='GET'
    ? /^\/v1\/(?:ndr|shipments\/[A-Za-z0-9_-]+|pincodes\/\d{6})$/.test(u.pathname)
    : init?.method==='POST' && /^\/v1\/shipments\/[A-Za-z0-9_-]+\/(?:reattempt|address|rto)$/.test(u.pathname)
      && !!new Headers(init.headers).get('Idempotency-Key');
  if(!allowed || u.origin!==sandboxOrigin || u.username || u.password || Date.now()>=windowEnd)
    return Response.json({error:'Action unavailable'},{status:403});
  return fetch(u,{...init,redirect:'error'});
};

// Never clone the persistent operator database. Each session starts from synthetic seeds.
export async function reviewerPool():Promise<RequestHandler>{
  const seed=new Database(':memory:');
  runMigrations(seed);
  await seedDemo(sandbox(seed));
  const image=seed.serialize();
  seed.close();
  const sessions=new Map<string,{db:Database.Database,router:RequestHandler,until:number,hits:number[]}>();
  const digest=(token:string)=>createHash('sha256').update(token).digest('hex');
  function prune(){
    for(const [key,item] of sessions)if(item.until<=Date.now()){
      sessions.delete(key);
      item.db.close();
    }
  }
  let starts:number[]=[];
  return (req,res,next)=>{
    prune();
    if(req.method==='POST' && req.path==='/ops/login'){
      starts=starts.filter(t=>t>Date.now()-60000);
      if(sessions.size>=12||starts.length>=12){res.status(429).json({error:{message:'Demo busy. Try again later.'}});return;}
      if(req.body?.password!==''||Object.keys(req.body).length!==1){res.sendStatus(400);return;}
      starts.push(Date.now());
      const db=new Database(Buffer.from(image));
      db.pragma('foreign_keys = ON');
      const router=operations({...sandbox(db),demo:true,onDemoLogin(token){
        sessions.set(digest(token),{router,db,hits:[],until:Date.now()+900000});
      }});
      router(req,res,next);
      return;
    }
    const key=digest(req.get('X-Ops-Session')??'');
    const item=sessions.get(key);
    if(!item || !/^\/(?:ops|chat)\//.test(req.path)||/\/login\/?$/i.test(req.path)){
      res.status(401).json({error:{message:'Open a new reviewer demo.'}});return;
    }
    if(req.method==='POST'&&req.path==='/ops/logout'){
      sessions.delete(key);item.db.close();res.json({ok:true});return;
    }
    item.hits=item.hits.filter(at=>at>Date.now()-60000);
    if(item.hits.length>=120){res.sendStatus(429);return;}
    item.hits.push(Date.now());
    item.router(req,res,next);
  };
}
