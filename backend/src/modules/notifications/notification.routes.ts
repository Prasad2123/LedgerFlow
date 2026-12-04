import { Router, type Request, type Response } from 'express';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { NotificationService } from './notification.service.js';

export function createNotificationRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new NotificationService(dbProvider);

  router.get('/', async (req: Request, res: Response, next) => {
    try {
      const q = paginationQuerySchema.parse({
        page: req.query.page,
        limit: req.query.limit,
      });
      const data = await service.listNotifications(req.tenant!.organizationId, req.auth!.userId, {
        page: q.page,
        limit: q.limit,
        unreadOnly: req.query.unreadOnly === 'true',
        type: typeof req.query.type === 'string' ? req.query.type : undefined,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/refresh', async (req: Request, res: Response, next) => {
    try {
      const data = await service.refreshOperationalAlerts(req.tenant!.organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/mark-all-read', async (req: Request, res: Response, next) => {
    try {
      const data = await service.markAllAsRead(req.tenant!.organizationId, req.auth!.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/read', async (req: Request, res: Response, next) => {
    try {
      const data = await service.markAsRead(
        req.tenant!.organizationId,
        req.auth!.userId,
        String(req.params.id),
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
