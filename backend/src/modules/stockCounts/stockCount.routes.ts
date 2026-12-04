import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { StockCountService } from './stockCount.service.js';

const createSessionSchema = z.object({
  warehouseId: z.string().uuid(),
  countDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(1000).optional(),
  productIds: z.array(z.string().uuid()).optional(),
});

const updateItemsSchema = z.object({
  entries: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        countedQuantity: z.coerce.number().min(0),
        remarks: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .min(1),
});

const rejectSchema = z.object({
  notes: z.string().trim().max(500).optional(),
});

export function createStockCountRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new StockCountService(dbProvider);

  router.get('/', requirePermission('inventory:view'), async (req: Request, res: Response, next) => {
    try {
      const q = paginationQuerySchema.extend({ status: z.string().optional() }).parse(req.query);
      const data = await service.listCounts(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('inventory:adjust'),
    validateBody(createSessionSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createCountSession(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.body,
        );
        res.status(201).json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:id',
    requirePermission('inventory:view'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.getCountById(
          req.tenant!.organizationId,
          String(req.params.id),
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/:id/items',
    requirePermission('inventory:adjust'),
    validateBody(updateItemsSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.updateCountItems(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          req.body.entries,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:id/submit',
    requirePermission('inventory:adjust'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.submitCount(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:id/approve',
    requirePermission('approvals:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.approveAndApplyCount(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:id/reject',
    requirePermission('approvals:manage'),
    validateBody(rejectSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.rejectCount(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          req.body.notes,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
