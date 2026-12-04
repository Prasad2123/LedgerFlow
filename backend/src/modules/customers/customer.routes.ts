import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { GSTIN_REGEX } from '../organizations/organization.service.js';
import { CustomerService } from './customer.service.js';

const customerSchema = z.object({
  name: z.string().trim().min(1).max(200),
  customerType: z.enum(['retail', 'wholesale', 'business', 'walk_in']).optional().default('retail'),
  phone: z.string().trim().max(30).nullable().optional(),
  email: z.string().trim().email().nullable().optional().or(z.literal('')),
  billingAddress: z.string().trim().max(1000).nullable().optional(),
  shippingAddress: z.string().trim().max(1000).nullable().optional(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(GSTIN_REGEX, 'Invalid GSTIN format')
    .nullable()
    .optional()
    .or(z.literal('')),
  state: z.string().trim().max(100).nullable().optional(),
  pinCode: z.string().trim().max(20).nullable().optional(),
  openingBalance: z.coerce.number().min(0).optional().default(0),
  creditLimit: z.coerce.number().min(0).optional().default(0),
  paymentTerms: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

export function createCustomerRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new CustomerService(dbProvider);

  router.get(
    '/',
    requirePermission('customers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const q = paginationQuerySchema
          .extend({ status: z.enum(['active', 'archived', 'all']).optional() })
          .parse(req.query);
        const data = await service.listCustomers(req.tenant!.organizationId, q);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/',
    requirePermission('customers:manage'),
    validateBody(customerSchema),
    async (req: Request, res: Response, next) => {
      try {
        const created = await service.createCustomer(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.body,
        );
        res.status(201).json({ success: true, data: created });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/ageing',
    requirePermission('customers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.getReceivablesAgeing(req.tenant!.organizationId);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:id',
    requirePermission('customers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.getCustomerDetails(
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
    requirePermission('customers:manage'),
    validateBody(customerSchema.partial()),
    async (req: Request, res: Response, next) => {
      try {
        const updated = await service.updateCustomer(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          req.body,
        );
        res.json({ success: true, data: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/:id',
    requirePermission('customers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const archived = await service.archiveCustomer(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
        );
        res.json({ success: true, data: archived });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
