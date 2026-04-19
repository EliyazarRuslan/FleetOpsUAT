import { NextRequest, NextResponse } from 'next/server';
import { createLogger } from './logger';

const logger = createLogger('api');

export function withMetrics(
  handler: (req: NextRequest, ctx?: unknown) => Promise<NextResponse>,
  routeName: string,
) {
  return async (req: NextRequest, ctx?: unknown): Promise<NextResponse> => {
    const start = performance.now();
    let status = 500;

    try {
      const res = await handler(req, ctx);
      status = res.status;
      return res;
    } catch (err) {
      logger.error(`${routeName} unhandled error`, {
        error: err instanceof Error ? err.message : String(err),
        method: req.method,
        url: req.url,
      });
      throw err;
    } finally {
      const duration = Math.round(performance.now() - start);
      logger.info(`${req.method} ${routeName}`, {
        status,
        duration,
        method: req.method,
      });
    }
  };
}
