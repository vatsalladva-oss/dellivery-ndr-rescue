import type { NextFunction, Request, Response } from 'express';
import type { Logger } from '../utils/logger';

export function createRequestLogger(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      const routePath =
        req.route && typeof req.route.path === 'string'
          ? `${req.baseUrl}${req.route.path}`
          : `${req.baseUrl}${req.path}`;

      logger.info('http_request', {
        method: req.method,
        path: /^\/api\/(eval|chat)(\/|$)/.test(req.originalUrl) ? '/api/conversation' : routePath,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      });
    });

    next();
  };
}
