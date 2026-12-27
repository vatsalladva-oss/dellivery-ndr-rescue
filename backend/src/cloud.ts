import {reviewerPool,officialTransport,windowEnd} from './assignment';
import {ConversationService} from './conversationService';
import {TmsRateLimiter} from './tms/rateLimiter';
import {sandboxOrigin} from './tms/origin';
import express from 'express';
import path from 'node:path';
import {createApp} from './app';
import {loadConfig} from './config/env';
import {openDatabase} from './db';
import {runMigrations} from './db/migrate';
import {sandbox,seedDemo} from './demo';
import {configurePrivacy,expireMessageText,requirePrivacyKey} from './privacy';
import {createLogger} from './utils/logger';

export async function cloud(env:NodeJS.ProcessEnv) {
  const c=loadConfig(env);
  const keys=[c.DATA_ENCRYPTION_KEY,c.EVAL_ENCRYPTION_KEY,c.OPS_PASSWORD];
  if(c.NODE_ENV!=='production' || !c.OPS_PASSWORD || c.OPS_PASSWORD.trim().length<32 ||
     !c.DATA_ENCRYPTION_KEY || !c.EVAL_ENCRYPTION_KEY || new Set(keys).size!==3 ||
     !/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(c.EVAL_ENCRYPTION_KEY) ||
     !path.isAbsolute(c.DATABASE_PATH) || path.basename(c.DATABASE_PATH)!=='cloud-demo.sqlite' ||
     c.TMS_POLL_ENABLED || c.TMS_API_KEY || c.TMS_TENANT_ID || c.INGESTION_ADMIN_KEY ||
     c.LLM_API_KEY || c.LLM_PROVIDER!=='disabled' || c.LLM_MAX_RETRIES!==0 ||
     c.LLM_MODEL!=='gemini-3.5-flash-lite' || c.GEMINI_FREE_ONLY!=='YES')
    throw Error('Invalid isolated demo configuration');

  const db=openDatabase(c.resolvedDatabasePath);
  try {
    configurePrivacy(db,c.DATA_ENCRYPTION_KEY);
    requirePrivacyKey(db);
    runMigrations(db);
    const demo=sandbox(db);
    if(!db.prepare('SELECT 1 FROM ndr_shipments LIMIT 1').get()) await seedDemo(demo);
    if(db.prepare("SELECT count(*) FROM ndr_shipments WHERE tenant_id='demo'").pluck().get()!==126)
      throw Error('Incomplete demo seed');
    demo.agent.store.recoverInterrupted();
    expireMessageText(db,c.MESSAGE_RETENTION_DAYS);

    const logger=createLogger('error');
    const reviewer=env.REVIEWER_DEMO==='true'?await reviewerPool():undefined;
    const conversations=env.EVAL_ENABLED==='true' && Date.now()<windowEnd?new ConversationService(db,{
      baseUrl:sandboxOrigin,fetchImpl:officialTransport,logger,encryptionKey:c.EVAL_ENCRYPTION_KEY,
      ttlMinutes:c.EVAL_TTL_MINUTES,timeoutMs:c.TMS_TIMEOUT_MS,maxRetries:c.TMS_MAX_RETRIES,
      retryBaseMs:c.TMS_RETRY_BASE_MS,rateLimiter:new TmsRateLimiter({maxRequestsPerMinute:Math.min(25,c.TMS_RATE_LIMIT_PER_MINUTE)})
    }):undefined;
    conversations?.recoverInterrupted();
    const api=createApp({db,logger,reviewer,conversations,evalOnlyUntil:windowEnd,evaluatorClosed:!conversations,
      evalRpm:c.EVAL_REQUESTS_PER_MINUTE,ops:{...demo,demo:true,reviewerAvailable:reviewer?true:undefined,password:c.OPS_PASSWORD}});
    const app=express();
    app.disable('x-powered-by');
    app.use((req,res,next)=>{
      res.set({'Strict-Transport-Security':'max-age=31536000','X-Content-Type-Options':'nosniff',
        'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"});
      if(/^\/(api|health)(\/|$)/i.test(req.path)) return api(req,res);
      next();
    });
    const root=path.resolve(__dirname,'../../frontend/dist');
    app.use('/assets',express.static(path.join(root,'assets'),{index:false,redirect:false,dotfiles:'deny'}));
    app.get(['/','/dashboard','/shipments','/inbox','/simulator','/audit','/brands'],
      (_req,res)=>res.sendFile(path.join(root,'index.html')));
    app.use((_req,res)=>res.sendStatus(404));
    app.use(((_err,_req,res,_next)=>res.sendStatus(500)) as express.ErrorRequestHandler);
    return {app,db,port:c.PORT,host:c.BIND_HOST};
  } catch(error){db.close();throw error;}
}

if(require.main===module) {
  process.umask(0o077);
  cloud(process.env).then(({app,db,port,host})=>{
    const server=app.listen(port,host);
    process.once('SIGTERM',()=>server.close(()=>db.close()));
  }).catch(()=>{console.error('Isolated demo startup failed');process.exitCode=1;});
}
