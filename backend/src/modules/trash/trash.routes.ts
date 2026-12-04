import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { TrashService, type SoftDeletableEntity } from './trash.service.js';

const entityTypes = [
  'sales_invoice',
  'purchase',
  'expense',
  'payment',
  'quotation',
  'sales_order',
  'purchase_order',
  'job_work_order',
  'journal_voucher',
] as const;

const mutationSchema = z.object({
  entityType: z.enum(entityTypes),
  entityId: z.string().uuid(),
});

export function createTrashRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new TrashService(dbProvider);

  router.get('/', requirePermission('settings:manage'), async (req: Request, res: Response, next) => {
    try {
      const entityType =
        typeof req.query.entityType === 'string' &&
        (entityTypes as readonly string[]).includes(req.query.entityType)
          ? (req.query.entityType as SoftDeletableEntity)
          : undefined;
      const data = await service.listTrash(req.tenant!.organizationId, entityType);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/delete',
    requirePermission('settings:manage'),
    validateBody(mutationSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.softDelete(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.body.entityType,
          req.body.entityId,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/restore',
    requirePermission('settings:manage'),
    validateBody(mutationSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.restore(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.body.entityType,
          req.body.entityId,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
