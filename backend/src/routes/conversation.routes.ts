import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type { ConversationService } from '../conversationService';
import { HttpError } from '../middleware/errorHandler';
import { TmsError } from '../tms/errors';

const key = z.string().min(1).max(512).regex(/^[!-~]+$/);
const awb = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/);
const start = z.object({awb,tms_api_key:key}).strict();
const chatStart = z.object({awb}).strict();
const message = z.object({text:z.string().max(2000).trim().min(1)}).strict();

function bearer(req: Request) {
  const parsed = key.safeParse(/^Bearer (.+)$/i.exec(req.get('authorization') ?? '')?.[1]);
  if (!parsed.success) throw new HttpError(401,'AUTH_REQUIRED','Bearer credential required');
  return parsed.data;
}

function safeError(err: unknown) {
  if (err instanceof HttpError) return err;
  if (err instanceof TmsError) {
    switch (err.kind) {
      case 'auth': return new HttpError(401,'TMS_AUTH_FAILED','TMS authentication failed');
      case 'not_found': return new HttpError(404,'SHIPMENT_NOT_FOUND','Shipment not found');
      case 'timeout': return new HttpError(504,'TMS_TIMEOUT','TMS timed out');
      case 'rate_limited': return new HttpError(429,'TMS_RATE_LIMIT','Try again later');
      case 'network':
      case 'server_error': return new HttpError(503,'TMS_UNAVAILABLE','TMS temporarily unavailable');
      default: return new HttpError(502,'TMS_RESPONSE_ERROR','Unable to verify TMS response');
    }
  }
  return new HttpError(500,'CONVERSATION_ERROR','Unable to process conversation');
}

function endpoint(handler: (req: Request) => Promise<unknown>) {
  return (req: Request,res: Response,next: NextFunction) => {
    res.set('Cache-Control','no-store');
    handler(req).then(result => res.json(result)).catch(err => next(safeError(err)));
  };
}

export function conversationRouter(service: Pick<ConversationService,"start"|"message">, chat = false) {
  const router = Router();
  router.post('/conversations',endpoint(async req => {
    if (chat) {
      const body = chatStart.safeParse(req.body);
      if (!body.success) throw new HttpError(400,'INVALID_REQUEST','Valid AWB required');
      return service.start(body.data.awb,bearer(req),true);
    }
    const body = start.safeParse(req.body);
    if (!body.success) throw new HttpError(400,'INVALID_REQUEST','Valid AWB and TMS key required');
    return service.start(body.data.awb,body.data.tms_api_key);
  }));
  router.post('/conversations/:id/messages',endpoint(async req => {
    const body = message.safeParse(req.body);
    if (!body.success) throw new HttpError(400,'INVALID_MESSAGE','Expected 1 to 2000 characters');
    const id = z.uuidv4().safeParse(req.params.id);
    if (!id.success) throw new HttpError(404,'CONVERSATION_NOT_FOUND','Conversation not found');
    return service.message(id.data,body.data.text,chat ? bearer(req) : undefined);
  }));
  return router;
}
