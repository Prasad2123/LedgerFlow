import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { SalesExtensionsService } from './salesExtensions.service.js';

const createRecurringSchema = z.object({
  scheduleName: z.string().trim().min(2).max(160),
  customerId: z.string().uuid().nullable().optional(),
  frequency: z.enum(['weekly', 'monthly', 'quarterly', 'yearly']),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  autoFinalize: z.boolean().optional().default(true),
  templatePayload: z.record(z.unknown()),
});

const createJobWorkSchema = z.object({
  direction: z.enum(['outward', 'inward']).default('outward'),
  partyType: z.enum(['customer', 'supplier']).default('supplier'),
  customerId: z.string().uuid().nullable().optional(),
  supplierId: z.string().uuid().nullable().optional(),
  warehouseId: z.string().uuid().nullable().optional(),
  challanRef: z.string().trim().max(80).optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  expectedReturnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  processType: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid().optional(),
        itemName: z.string().trim().min(1).max(200),
        quantity: z.coerce.number().positive(),
        unitCost: z.coerce.number().min(0).optional().default(0),
        remarks: z.string().trim().max(300).optional(),
      }),
    )
    .min(1),
});

export function createSalesExtensionsRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new SalesExtensionsService(dbProvider);

  // Auto-Billing
  router.get('/recurring', requirePermission('sales:view'), async (req: Request, res: Response, next) => {
    try {
      const items = await service.listRecurring(req.tenant!.organizationId);
      res.json({ success: true, data: { items } });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/recurring',
    requirePermission('sales:create'),
    validateBody(createRecurringSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createRecurring(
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

  router.patch('/recurring/:id', requirePermission('sales:create'), async (req: Request, res: Response, next) => {
    try {
      const status = z.enum(['active', 'paused', 'completed']).parse(req.body.status);
      const data = await service.updateRecurringStatus(
        req.tenant!.organizationId,
        String(req.params.id),
        status,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/recurring/:id/run', requirePermission('sales:create'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.runRecurringSchedule(
        req.tenant!.organizationId,
        req.auth!.userId,
        String(req.params.id),
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/recurring/process-due', requirePermission('sales:create'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.processDueSchedules(req.tenant!.organizationId, req.auth!.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  // Job Work Orders
  router.get('/job-work', requirePermission('sales:view'), async (req: Request, res: Response, next) => {
    try {
      const items = await service.listJobWork(req.tenant!.organizationId);
      res.json({ success: true, data: { items } });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/job-work',
    requirePermission('sales:create'),
    validateBody(createJobWorkSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createJobWork(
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

  router.patch('/job-work/:id', requirePermission('sales:create'), async (req: Request, res: Response, next) => {
    try {
      const status = z.enum(['open', 'in_process', 'completed', 'cancelled']).parse(req.body.status);
      const data = await service.updateJobWorkStatus(
        req.tenant!.organizationId,
        String(req.params.id),
        status,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  // E-Invoice Hub
  router.get('/e-invoice', requirePermission('sales:view'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.listEInvoices(req.tenant!.organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/e-invoice/:id/json', requirePermission('sales:view'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.getNicEInvoiceJson(req.tenant!.organizationId, String(req.params.id));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post('/e-invoice/:id/irn', requirePermission('sales:create'), async (req: Request, res: Response, next) => {
    try {
      const body = z
        .object({
          irn: z.string().trim().max(120).optional(),
          ackNumber: z.string().trim().max(80).optional(),
          signedQr: z.string().trim().max(1000).optional(),
        })
        .parse(req.body || {});
      const data = await service.recordIrn(
        req.tenant!.organizationId,
        req.auth!.userId,
        String(req.params.id),
        body,
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
