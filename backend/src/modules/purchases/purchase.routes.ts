import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { PurchaseService } from './purchase.service.js';

const purchaseLineSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  batchId: z.string().uuid().nullable().optional(),
  batchNumber: z.string().trim().max(100).optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hsnSac: z.string().trim().max(30).nullable().optional(),
  quantity: z.coerce.number().positive(),
  unitCost: z.coerce.number().min(0),
  discountAmount: z.coerce.number().min(0).optional().default(0),
  taxRate: z.coerce.number().min(0).max(100).optional(),
});

const initialPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(['cash', 'upi', 'card', 'bank_transfer', 'other']),
  referenceNumber: z.string().trim().max(120).optional(),
});

const createPurchaseSchema = z.object({
  supplierId: z.string().uuid(),
  warehouseId: z.string().uuid().optional(),
  purchaseOrderId: z.string().uuid().nullable().optional(),
  goodsReceiptId: z.string().uuid().nullable().optional(),
  supplierInvoiceNumber: z.string().trim().max(100).optional(),
  supplierInvoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  discountAmount: z.coerce.number().min(0).optional().default(0),
  shippingCharges: z.coerce.number().min(0).optional().default(0),
  additionalCharges: z.coerce.number().min(0).optional().default(0),
  notes: z.string().trim().max(2000).optional(),
  items: z.array(purchaseLineSchema).min(1),
  receiveImmediately: z.boolean().optional().default(false),
  initialPayment: initialPaymentSchema.optional(),
});

const receivePurchaseSchema = z.object({
  initialPayment: initialPaymentSchema.optional(),
});

export function createPurchaseRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new PurchaseService(dbProvider);

  router.get(
    '/',
    requirePermission('purchases:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const q = paginationQuerySchema
          .extend({
            status: z.string().optional(),
            fromDate: z.string().optional(),
            toDate: z.string().optional(),
          })
          .parse(req.query);
        const data = await service.listPurchases(req.tenant!.organizationId, q);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/',
    requirePermission('purchases:manage'),
    validateBody(createPurchaseSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createPurchase(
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
        const data = await service.getPurchaseById(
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
    '/:id',
    requirePermission('purchases:manage'),
    validateBody(createPurchaseSchema.partial()),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.updateDraftPurchase(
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

  router.post(
    '/:id/receive',
    requirePermission('purchases:manage'),
    validateBody(receivePurchaseSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.receivePurchase(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          req.body.initialPayment,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
