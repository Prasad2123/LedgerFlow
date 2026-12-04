import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { DashboardService, type DashboardScope } from './dashboard.service.js';

const dateRangeSchema = z.object({
  preset: z
    .enum([
      'today',
      'yesterday',
      'last_7_days',
      'last_30_days',
      'this_month',
      'prev_month',
      'current_fy',
      'custom',
    ])
    .optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

function buildDashboardScope(req: Request): DashboardScope {
  const tenant = req.tenant!;
  const isOwner = tenant.isOwner;
  const p = tenant.permissions;
  return {
    canViewFinancials: isOwner || p.has('reports:view'),
    canViewSales: isOwner || p.has('sales:view') || p.has('reports:view'),
    canViewPurchases: isOwner || p.has('purchases:manage') || p.has('reports:view'),
    canViewExpenses: isOwner || p.has('expenses:manage') || p.has('reports:view'),
    canViewApprovals: isOwner || p.has('approvals:manage'),
    canViewCustomers: isOwner || p.has('customers:manage') || p.has('sales:view'),
    canViewSuppliers: isOwner || p.has('suppliers:manage') || p.has('purchases:manage'),
  };
}

export function createDashboardRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new DashboardService(dbProvider);

  router.get(
    '/summary',
    requirePermission('dashboard:view'),
    async (req: Request, res: Response, next) => {
      try {
        const range = dateRangeSchema.parse(req.query);
        const scope = buildDashboardScope(req);
        const data = await service.getSummary(req.tenant!.organizationId, range, scope);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/recent-activity',
    requirePermission('dashboard:view'),
    async (req: Request, res: Response, next) => {
      try {
        const range = dateRangeSchema.parse(req.query);
        const scope = buildDashboardScope(req);
        const data = await service.getRecentActivity(req.tenant!.organizationId, range, scope);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/sales-chart',
    requirePermission('dashboard:view'),
    async (req: Request, res: Response, next) => {
      try {
        const range = dateRangeSchema.parse(req.query);
        const scope = buildDashboardScope(req);
        const data = await service.getCharts(req.tenant!.organizationId, range, scope);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/search',
    requirePermission('dashboard:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = typeof req.query.q === 'string' ? req.query.q : '';
        const scope = buildDashboardScope(req);
        const data = await service.globalSearch(req.tenant!.organizationId, q, scope);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
