import { Router, type Request, type Response } from 'express';
import { realtimeBus, type RealtimeEventPayload } from '../../lib/realtimeBus.js';

const HEARTBEAT_INTERVAL_MS = 25_000;

export function createRealtimeRouter(): Router {
  const router = Router();

  router.get('/events', (req: Request, res: Response) => {
    const organizationId = req.tenant!.organizationId;

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (eventName: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    writeEvent('connected', {
      businessId: organizationId,
      timestamp: new Date().toISOString(),
    });

    const unsubscribe = realtimeBus.subscribe(organizationId, (payload: RealtimeEventPayload) => {
      writeEvent('entity_sync', payload);
    });

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': heartbeat\n\n');
      }
    }, HEARTBEAT_INTERVAL_MS);
    heartbeat.unref?.();

    const cleanup = () => {
      clearInterval(heartbeat);
      unsubscribe();
    };

    req.on('close', cleanup);
    req.on('error', cleanup);
  });

  return router;
}
