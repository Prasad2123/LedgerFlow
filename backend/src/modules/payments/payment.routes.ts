import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { PaymentService } from './payment.service.js';

const createPaymentSchema = z.object({
  partyType: z.enum(['customer', 'supplier']),
  isRefund: z.boolean().optional().default(false),
  customerId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
  salesInvoiceId: z.string().uuid().optional(),
  purchaseId: z.string().uuid().optional(),
  bankAccountId: z.string().uuid().nullable().optional(),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(['cash', 'upi', 'card', 'bank_transfer', 'cheque', 'other']),
  referenceNumber: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
  idempotencyKey: z.string().trim().max(160).optional(),
});

const createTdsSchema = z.object({
  direction: z.enum(['receivable', 'payable']).default('receivable'),
  customerId: z.string().uuid().optional(),
  supplierId: z.string().uuid().optional(),
  salesInvoiceId: z.string().uuid().optional(),
  purchaseId: z.string().uuid().optional(),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sectionCode: z.string().trim().min(2).max(30),
  ratePercent: z.coerce.number().min(0).max(100),
  baseAmount: z.coerce.number().positive(),
  tdsAmount: z.coerce.number().min(0).optional(),
  certificateNumber: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(500).optional(),
});

export function createPaymentRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new PaymentService(dbProvider);

  router.get(
    '/',
    requirePermission('payments:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const q = paginationQuerySchema
          .extend({
            direction: z.enum(['incoming', 'outgoing']).optional(),
            paymentMethod: z.string().optional(),
            fromDate: z.string().optional(),
            toDate: z.string().optional(),
          })
          .parse(req.query);
        const data = await service.listPayments(req.tenant!.organizationId, q);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/',
    requirePermission('payments:manage'),
    validateBody(createPaymentSchema),
    async (req: Request, res: Response, next) => {
      try {
        const headerIdem = req.headers['idempotency-key'];
        const idempotencyKey =
          req.body.idempotencyKey || (typeof headerIdem === 'string' ? headerIdem : undefined);

        const result = await service.createPayment(req.tenant!.organizationId, req.auth!.userId, {
          ...req.body,
          idempotencyKey,
        });

        res.status(result.deduplicated ? 200 : 201).json({
          success: true,
          data: result.payment,
          deduplicated: result.deduplicated,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/tds', requirePermission('payments:manage'), async (req: Request, res: Response, next) => {
    try {
      const direction =
        req.query.direction === 'payable' || req.query.direction === 'receivable'
          ? req.query.direction
          : undefined;
      const items = await service.listTdsEntries(req.tenant!.organizationId, direction);
      res.json({ success: true, data: { items } });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/tds',
    requirePermission('payments:manage'),
    validateBody(createTdsSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createTdsEntry(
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

  return router;
}
