import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { PurchaseOrderService } from './purchaseOrder.service.js';

const createPoSchema = z.object({
  supplierId: z.string().uuid(),
  warehouseId: z.string().uuid().optional(),
  orderDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  expectedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  discountAmount: z.coerce.number().min(0).optional().default(0),
  notes: z.string().trim().max(2000).optional(),
  submitForApproval: z.boolean().optional().default(false),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        variantId: z.string().uuid().nullable().optional(),
        quantity: z.coerce.number().positive(),
        unitCost: z.coerce.number().min(0),
        discountAmount: z.coerce.number().min(0).optional().default(0),
        taxRate: z.coerce.number().min(0).max(100).optional(),
      }),
    )
    .min(1),
});

const statusSchema = z.object({
  status: z.enum(['approved', 'ordered', 'cancelled']),
});

export function createPurchaseOrderRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new PurchaseOrderService(dbProvider);

  router.get('/', requirePermission('purchases:manage'), async (req: Request, res: Response, next) => {
    try {
      const q = paginationQuerySchema.extend({ status: z.string().optional() }).parse(req.query);
      const data = await service.listPurchaseOrders(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('purchases:manage'),
    validateBody(createPoSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createPurchaseOrder(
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
        const data = await service.getPurchaseOrderById(
          req.tenant!.organizationId,
          String(req.params.id),
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:id/status',
    requirePermission('purchases:manage'),
    validateBody(statusSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.updateStatus(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          req.body.status,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
