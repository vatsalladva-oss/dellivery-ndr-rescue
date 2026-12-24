import crypto from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { HttpError } from '../middleware/errorHandler';
import type { NdrIngestionService } from '../tms/ingestion.service';
import type { TmsRateLimiter } from '../tms/rateLimiter';

const syncBodySchema = z
  .object({
    start_page: z.number().int().positive().optional(),
    max_pages: z.number().int().positive().max(100).optional(),
    status: z.enum(['open', 'closed']).optional(),
  })
  .optional();

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function requireAdminKey(configuredKey: string | undefined) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!configuredKey) {
      next(new HttpError(503, 'ADMIN_KEY_NOT_CONFIGURED', 'Internal ingestion endpoint is not configured'));
      return;
    }

    const headerKey = req.header('x-admin-key');
    const authHeader = req.header('authorization');
    const bearerKey =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const provided = headerKey ?? bearerKey;

    if (!provided || !timingSafeEqualString(provided, configuredKey)) {
      next(new HttpError(401, 'UNAUTHORIZED', 'Missing or invalid admin key'));
      return;
    }

    next();
  };
}

export function createIngestionRouter(options: {
  ingestionService: NdrIngestionService;
  rateLimiter: TmsRateLimiter;
  adminKey?: string;
}): Router {
  const router = Router();
  router.use(requireAdminKey(options.adminKey));

  router.get('/status', (_req, res) => {
    res.json({
      ingestion: options.ingestionService.getStatus(),
      rate_limiter: options.rateLimiter.getSnapshot(),
    });
  });

  router.post('/sync', async (req, res, next) => {
    try {
      const parsed = syncBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid sync request parameters');
      }

      const result = await options.ingestionService.syncOpenNdrs({
        startPage: parsed.data?.start_page,
        maxPages: parsed.data?.max_pages,
        status: parsed.data?.status,
      });
      res.status(200).json({
        result,
        rate_limiter: options.rateLimiter.getSnapshot(),
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
