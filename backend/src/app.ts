import { operations,type OpsOptions } from './routes/ops';
import express, { type Express } from 'express';
import type Database from 'better-sqlite3';
import { HttpError, createErrorHandler, notFoundHandler } from './middleware/errorHandler';
import { createRequestLogger } from './middleware/requestLogger';
import { conversationRouter } from './routes/conversation.routes';
import type { ConversationService } from './conversationService';
import { createHealthRouter } from './routes/health.routes';
import { createIngestionRouter } from './routes/ingestion.routes';
import type { NdrIngestionService } from './tms/ingestion.service';
import type { TmsRateLimiter } from './tms/rateLimiter';
import type { Logger } from './utils/logger';

export interface AppDependencies {
  db: Database.Database;
  logger: Logger;
  evalRpm?:number;
  ops?: OpsOptions;
  evaluatorClosed?: boolean;
  evalOnlyUntil?: number;
  reviewer?: express.RequestHandler;
  conversations?: ConversationService;
  ingestionService?: NdrIngestionService;
  rateLimiter?: TmsRateLimiter;
  ingestionAdminKey?: string;
}

export function createApp({
  db,
  logger,
  ingestionService,
  ops,
  evaluatorClosed, evalOnlyUntil, reviewer,
  conversations,
  rateLimiter,
  ingestionAdminKey,
  evalRpm=120,
}: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use((req,res,next)=>{
    res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Cross-Origin-Resource-Policy':'same-origin'});
    next();
  });
  // Global sliding cap also bounds malformed IDs and requests from spoofed proxy addresses.
  const hits:number[]=[];
  app.use(['/api/eval','/api/chat'],(req,res,next)=>{
    const now=Date.now();while(hits.length && hits[0]!<=now-60000)hits.shift();
    if(hits.length>=evalRpm){res.set('Retry-After','60').status(429).json({error:{code:'RATE_LIMIT',message:'Try again later'}});return;}
    hits.push(now);next();
  },express.json({limit:'16kb',inflate:false}));
  app.use(express.json({limit:'64kb',inflate:false}));
  app.use(createRequestLogger(logger));

  app.use('/health', createHealthRouter(db));

  if (reviewer) app.use('/api/review',reviewer);
  if (ops) app.use('/api',operations({...ops,polling:ingestionService}));
  if (evaluatorClosed) {
    const closed = async () => { throw new HttpError(503,'EVALUATOR_CLOSED','Evaluation window closed'); };
    app.use('/api/eval',conversationRouter({start:closed,message:closed}));
  } else if (conversations) {
    if(evalOnlyUntil!==undefined)app.use('/api/eval',(_req,_res,next)=>next(Date.now()<evalOnlyUntil?undefined:new HttpError(503,'EVALUATOR_CLOSED','Evaluation window closed')));
    app.use('/api/eval',conversationRouter(conversations));
    if(evalOnlyUntil===undefined)app.use('/api/chat',conversationRouter(conversations,true));
  }

  if (ingestionService && rateLimiter) {
    app.use(
      '/api/ingestion',
      createIngestionRouter({
        ingestionService,
        rateLimiter,
        adminKey: ingestionAdminKey,
      }),
    );
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
