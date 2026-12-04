import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { ExpenseService } from './expense.service.js';

const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(120),
});

const createExpenseSchema = z.object({
  categoryId: z.string().uuid(),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  vendorName: z.string().trim().max(200).optional(),
  title: z.string().trim().min(1).max(250),
  amount: z.coerce.number().positive(),
  paymentMethod: z.enum(['cash', 'upi', 'card', 'bank_transfer', 'other']).optional().default('bank_transfer'),
  referenceNumber: z.string().trim().max(120).optional(),
  status: z.enum(['draft', 'approved', 'paid']).optional(),
  submitForApproval: z.boolean().optional().default(false),
});

const payExpenseSchema = z.object({
  paymentMethod: z.enum(['cash', 'upi', 'card', 'bank_transfer', 'other']).optional(),
  referenceNumber: z.string().trim().max(120).optional(),
});

export function createExpenseRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new ExpenseService(dbProvider);

  router.get('/categories', requirePermission('expenses:manage'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.listCategories(req.tenant!.organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/categories',
    requirePermission('expenses:manage'),
    validateBody(createCategorySchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createCategory(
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

  router.get('/summary', requirePermission('expenses:manage'), async (req: Request, res: Response, next) => {
    try {
      const q = z
        .object({ fromDate: z.string().optional(), toDate: z.string().optional() })
        .parse(req.query);
      const data = await service.getExpenseSummary(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', requirePermission('expenses:manage'), async (req: Request, res: Response, next) => {
    try {
      const q = paginationQuerySchema
        .extend({
          status: z.string().optional(),
          categoryId: z.string().uuid().optional(),
          fromDate: z.string().optional(),
          toDate: z.string().optional(),
        })
        .parse(req.query);
      const data = await service.listExpenses(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('expenses:manage'),
    validateBody(createExpenseSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createExpense(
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

  router.post(
    '/:id/approve',
    requirePermission('approvals:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.approveExpense(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:id/pay',
    requirePermission('expenses:manage'),
    validateBody(payExpenseSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.payExpense(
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
    '/:id/cancel',
    requirePermission('expenses:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.cancelExpense(
          req.tenant!.organizationId,
          req.auth!.userId,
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
