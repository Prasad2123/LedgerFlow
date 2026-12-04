import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { PurchaseReturnService } from './purchaseReturn.service.js';

const createReturnSchema = z.object({
  purchaseId: z.string().uuid(),
  warehouseId: z.string().uuid().optional(),
  returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reason: z.string().trim().min(2).max(500),
  items: z
    .array(
      z.object({
        purchaseItemId: z.string().uuid(),
        quantity: z.coerce.number().positive(),
      }),
    )
    .min(1),
});

const applyDebitNoteSchema = z.object({
  purchaseId: z.string().uuid(),
  amount: z.coerce.number().positive(),
});

export function createPurchaseReturnRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new PurchaseReturnService(dbProvider);

  router.get('/', requirePermission('purchases:manage'), async (req: Request, res: Response, next) => {
    try {
      const q = paginationQuerySchema
        .extend({ supplierId: z.string().uuid().optional() })
        .parse(req.query);
      const data = await service.listPurchaseReturns(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('purchase_returns:manage'),
    validateBody(createReturnSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createPurchaseReturn(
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
    requirePermission('purchases:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.getPurchaseReturnById(
          req.tenant!.organizationId,
          String(req.params.id),
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export function createDebitNoteRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new PurchaseReturnService(dbProvider);

  router.get('/', requirePermission('purchases:manage'), async (req: Request, res: Response, next) => {
    try {
      const q = paginationQuerySchema
        .extend({ status: z.string().optional(), supplierId: z.string().uuid().optional() })
        .parse(req.query);
      const data = await service.listDebitNotes(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:id/apply',
    requirePermission('purchase_returns:manage'),
    validateBody(applyDebitNoteSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.applyDebitNote(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          req.body,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
