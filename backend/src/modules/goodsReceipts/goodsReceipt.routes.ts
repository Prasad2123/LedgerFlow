import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { GoodsReceiptService } from './goodsReceipt.service.js';

const createGrnSchema = z.object({
  supplierId: z.string().uuid(),
  purchaseOrderId: z.string().uuid().nullable().optional(),
  warehouseId: z.string().uuid().optional(),
  receiptDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(2000).optional(),
  createPurchaseBill: z.boolean().optional().default(false),
  supplierInvoiceNumber: z.string().trim().max(100).optional(),
  items: z
    .array(
      z.object({
        purchaseOrderItemId: z.string().uuid().nullable().optional(),
        productId: z.string().uuid(),
        variantId: z.string().uuid().nullable().optional(),
        receivedQuantity: z.coerce.number().min(0),
        damagedQuantity: z.coerce.number().min(0).optional().default(0),
        unitCost: z.coerce.number().min(0),
        batchNumber: z.string().trim().max(100).optional(),
        expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
    )
    .min(1),
});

const createBillFromGrnSchema = z.object({
  supplierInvoiceNumber: z.string().trim().max(100).optional(),
  supplierInvoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export function createGoodsReceiptRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new GoodsReceiptService(dbProvider);

  router.get('/', requirePermission('purchases:manage'), async (req: Request, res: Response, next) => {
    try {
      const q = paginationQuerySchema.parse(req.query);
      const data = await service.listGoodsReceipts(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('purchases:manage'),
    validateBody(createGrnSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createGoodsReceipt(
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
        const data = await service.getGoodsReceiptById(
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
    '/:id/create-bill',
    requirePermission('purchases:manage'),
    validateBody(createBillFromGrnSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createBillFromGrn(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          req.body,
        );
        res.status(201).json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
