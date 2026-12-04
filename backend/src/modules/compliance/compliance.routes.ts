import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { ComplianceService } from './compliance.service.js';

const createEwaySchema = z.object({
  salesInvoiceId: z.string().uuid(),
  ewayBillNumber: z.string().trim().max(80).optional(),
  transporterName: z.string().trim().max(160).optional(),
  transporterId: z.string().trim().max(40).optional(),
  vehicleNumber: z.string().trim().max(40).optional(),
  distanceKm: z.coerce.number().int().min(0).max(10000).default(50),
  transportMode: z.enum(['road', 'rail', 'air', 'ship']).default('road'),
  supplyType: z.string().trim().max(30).optional(),
  validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const importGstrSchema = z.object({
  returnType: z.enum(['2A', '2B']),
  filingPeriod: z.string().regex(/^\d{4}-\d{2}$/),
  records: z
    .array(
      z.object({
        supplierGstin: z.string().trim().min(5).max(20),
        supplierName: z.string().trim().max(200).optional(),
        invoiceNumber: z.string().trim().min(1).max(80),
        invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        taxableAmount: z.coerce.number().min(0),
        cgstAmount: z.coerce.number().min(0).optional(),
        sgstAmount: z.coerce.number().min(0).optional(),
        igstAmount: z.coerce.number().min(0).optional(),
        totalTax: z.coerce.number().min(0).optional(),
        invoiceTotal: z.coerce.number().min(0).optional(),
      }),
    )
    .min(1),
});

const followupSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(140),
  triggerType: z.enum(['before_due', 'on_due', 'after_due']),
  daysOffset: z.coerce.number().int().min(0).max(365),
  channel: z.enum(['email', 'whatsapp', 'both']),
  subjectTemplate: z.string().trim().min(2).max(250),
  messageTemplate: z.string().trim().min(2).max(2000),
  isActive: z.boolean().default(true),
});

export function createComplianceRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new ComplianceService(dbProvider);

  // E-Way Dispatch
  router.get('/eway-bills', requirePermission('sales:view'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.listEwayBills(req.tenant!.organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/eway-bills',
    requirePermission('sales:create'),
    validateBody(createEwaySchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createEwayBill(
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

  // GST Overview & GSTR-2A/2B ITC Match
  router.get('/gst-overview', requirePermission('reports:view'), async (req: Request, res: Response, next) => {
    try {
      const month = typeof req.query.month === 'string' ? req.query.month : undefined;
      const data = await service.getGstOverview(req.tenant!.organizationId, month);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/gstr-portal', requirePermission('reports:view'), async (req: Request, res: Response, next) => {
    try {
      const returnType = req.query.returnType === '2B' ? '2B' : '2A';
      const period = typeof req.query.period === 'string' ? req.query.period : undefined;
      const data = await service.listGstrPortal(req.tenant!.organizationId, returnType, period);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/gstr-portal/import',
    requirePermission('purchases:manage'),
    validateBody(importGstrSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.importGstrPortal(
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

  // Payment Follow-up Rules
  router.get('/followups', requirePermission('payments:manage'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.listFollowups(req.tenant!.organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/followups',
    requirePermission('settings:manage'),
    validateBody(followupSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.saveFollowupRule(req.tenant!.organizationId, req.body);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
