import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { SalesService } from './sales.service.js';

const salesLineSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  batchId: z.string().uuid().nullable().optional(),
  description: z.string().trim().max(500).optional(),
  hsnSac: z.string().trim().max(30).nullable().optional(),
  quantity: z.coerce.number().positive(),
  unitPrice: z.coerce.number().min(0).optional(),
  discountPercent: z.coerce.number().min(0).max(100).optional().default(0),
  taxRate: z.coerce.number().min(0).max(100).optional(),
  isTaxExempt: z.boolean().optional(),
});

const initialPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(['cash', 'upi', 'card', 'bank_transfer', 'other']),
  referenceNumber: z.string().trim().max(120).optional(),
});

const createInvoiceSchema = z.object({
  customerId: z.string().uuid().nullable().optional(),
  walkInCustomerName: z.string().trim().max(200).optional(),
  warehouseId: z.string().uuid().optional(),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  placeOfSupply: z.string().trim().max(100).optional(),
  customerPoNumber: z.string().trim().max(100).optional(),
  paymentTerms: z.string().trim().max(100).optional(),
  taxInclusive: z.boolean().optional(),
  discountAmount: z.coerce.number().min(0).optional().default(0),
  shippingCharges: z.coerce.number().min(0).optional().default(0),
  packagingCharges: z.coerce.number().min(0).optional().default(0),
  additionalCharges: z.coerce.number().min(0).optional().default(0),
  roundOff: z.coerce.number().optional().default(0),
  notes: z.string().trim().max(2000).optional(),
  termsAndConditions: z.string().trim().max(4000).optional(),
  internalRemarks: z.string().trim().max(1000).optional(),
  quotationId: z.string().uuid().nullable().optional(),
  salesOrderId: z.string().uuid().nullable().optional(),
  docType: z
    .enum([
      'tax_invoice',
      'pos_bill',
      'proforma',
      'dispatch_challan',
      'export_tax',
      'export_proforma',
      'sales_adjustment',
    ])
    .optional(),
  currencyCode: z.string().trim().min(3).max(10).optional(),
  exchangeRate: z.coerce.number().positive().optional(),
  lutBondNumber: z.string().trim().max(100).optional(),
  portCode: z.string().trim().max(40).optional(),
  shippingBillNumber: z.string().trim().max(80).optional(),
  shippingBillDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  parentInvoiceId: z.string().uuid().nullable().optional(),
  bankAccountId: z.string().uuid().nullable().optional(),
  gstApplicableOverride: z.boolean().optional(),
  items: z.array(salesLineSchema).min(1),
  finalizeImmediately: z.boolean().optional().default(false),
  overrideCreditLimit: z.boolean().optional().default(false),
  initialPayment: initialPaymentSchema.optional(),
  idempotencyKey: z.string().trim().max(160).optional(),
});

const finalizeInvoiceSchema = z.object({
  initialPayment: initialPaymentSchema.optional(),
});

const cancelInvoiceSchema = z.object({
  reason: z.string().trim().min(2).max(500),
});

export function createSalesRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new SalesService(dbProvider);

  router.get(
    '/invoices',
    requirePermission('sales:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = paginationQuerySchema
          .extend({
            status: z.string().optional(),
            docType: z.string().optional(),
            customerId: z.string().uuid().optional(),
            fromDate: z.string().optional(),
            toDate: z.string().optional(),
          })
          .parse(req.query);
        const data = await service.listInvoices(req.tenant!.organizationId, q);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/invoices',
    requirePermission('sales:create'),
    validateBody(createInvoiceSchema),
    async (req: Request, res: Response, next) => {
      try {
        const headerIdem = req.headers['idempotency-key'];
        const idempotencyKey =
          req.body.idempotencyKey || (typeof headerIdem === 'string' ? headerIdem : undefined);

        const data = await service.createInvoice(req.tenant!.organizationId, req.auth!.userId, {
          ...req.body,
          idempotencyKey,
        });
        res.status(201).json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/invoices/:id',
    requirePermission('sales:view'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.getInvoiceById(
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
    '/invoices/:id/finalize',
    requirePermission('sales:create'),
    validateBody(finalizeInvoiceSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.finalizeInvoice(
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

  router.post(
    '/invoices/:id/convert',
    requirePermission('sales:create'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.convertToInvoice(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          { finalizeImmediately: req.body?.finalizeImmediately !== false },
        );
        res.status(201).json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/invoices/:id/cancel',
    requirePermission('sales:cancel'),
    validateBody(cancelInvoiceSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.cancelInvoice(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          req.body.reason,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
