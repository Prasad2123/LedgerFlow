import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { GSTIN_REGEX } from '../organizations/organization.service.js';
import { SupplierService } from './supplier.service.js';

const supplierSchema = z.object({
  name: z.string().trim().min(1).max(200),
  contactPerson: z.string().trim().max(200).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  email: z.string().trim().email().nullable().optional().or(z.literal('')),
  address: z.string().trim().max(1000).nullable().optional(),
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

export function createSupplierRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new SupplierService(dbProvider);

  router.get(
    '/',
    requirePermission('suppliers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const q = paginationQuerySchema
          .extend({ status: z.enum(['active', 'archived', 'all']).optional() })
          .parse(req.query);
        const data = await service.listSuppliers(req.tenant!.organizationId, q);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/',
    requirePermission('suppliers:manage'),
    validateBody(supplierSchema),
    async (req: Request, res: Response, next) => {
      try {
        const created = await service.createSupplier(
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
    requirePermission('suppliers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.getPayablesAgeing(req.tenant!.organizationId);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:id',
    requirePermission('suppliers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.getSupplierDetails(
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
    requirePermission('suppliers:manage'),
    validateBody(supplierSchema.partial()),
    async (req: Request, res: Response, next) => {
      try {
        const updated = await service.updateSupplier(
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
    requirePermission('suppliers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const archived = await service.archiveSupplier(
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
