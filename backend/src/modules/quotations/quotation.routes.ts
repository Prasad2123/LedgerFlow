import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { QuotationService } from './quotation.service.js';

const createQuotationSchema = z.object({
  customerId: z.string().uuid().nullable().optional(),
  customerName: z.string().trim().max(200).optional(),
  quotationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  placeOfSupply: z.string().trim().max(100).optional(),
  discountAmount: z.coerce.number().min(0).optional().default(0),
  notes: z.string().trim().max(2000).optional(),
  termsAndConditions: z.string().trim().max(4000).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        variantId: z.string().uuid().nullable().optional(),
        description: z.string().trim().max(500).optional(),
        hsnSac: z.string().trim().max(30).nullable().optional(),
        quantity: z.coerce.number().positive(),
        unitPrice: z.coerce.number().min(0).optional(),
        discountPercent: z.coerce.number().min(0).max(100).optional().default(0),
        taxRate: z.coerce.number().min(0).max(100).optional(),
        isTaxExempt: z.boolean().optional(),
      }),
    )
    .min(1),
});

const statusSchema = z.object({
  status: z.enum(['sent', 'accepted', 'rejected', 'expired']),
});

const convertInvoiceSchema = z.object({
  finalizeImmediately: z.boolean().optional().default(false),
  warehouseId: z.string().uuid().optional(),
});

export function createQuotationRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new QuotationService(dbProvider);

  router.get('/', requirePermission('quotations:manage'), async (req: Request, res: Response, next) => {
    try {
      const q = paginationQuerySchema.extend({ status: z.string().optional() }).parse(req.query);
      const data = await service.listQuotations(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('quotations:manage'),
    validateBody(createQuotationSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createQuotation(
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
    requirePermission('quotations:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.getQuotationById(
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
    requirePermission('quotations:manage'),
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

  router.post(
    '/:id/duplicate',
    requirePermission('quotations:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.duplicateQuotation(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
        );
        res.status(201).json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:id/convert-to-invoice',
    requirePermission('sales:create'),
    validateBody(convertInvoiceSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.convertToInvoice(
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

  router.post(
    '/:id/convert-to-order',
    requirePermission('sales_orders:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.convertToSalesOrder(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
        );
        res.status(201).json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
