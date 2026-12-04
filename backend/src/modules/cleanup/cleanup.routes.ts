import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { CleanupService, type CleanupEntityType } from './cleanup.service.js';

const mergeSchema = z.object({
  type: z.enum(['products', 'customers', 'suppliers']),
  sourceId: z.string().uuid(),
  targetId: z.string().uuid(),
});

export function createCleanupRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new CleanupService(dbProvider);

  router.get('/duplicates', requirePermission('settings:manage'), async (req: Request, res: Response, next) => {
    try {
      const raw = typeof req.query.type === 'string' ? req.query.type : 'products';
      const type: CleanupEntityType =
        raw === 'customers' || raw === 'suppliers' ? raw : 'products';
      const data = await service.findDuplicates(req.tenant!.organizationId, type);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/merge',
    requirePermission('settings:manage'),
    validateBody(mergeSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.mergeRecords(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.body.type,
          req.body.sourceId,
          req.body.targetId,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
