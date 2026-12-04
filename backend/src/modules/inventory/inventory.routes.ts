import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { InventoryService } from './inventory.service.js';

const adjustStockSchema = z.object({
  productId: z.string().uuid(),
  warehouseId: z.string().uuid().optional(),
  variantId: z.string().uuid().nullable().optional(),
  batchId: z.string().uuid().nullable().optional(),
  adjustmentType: z.enum(['positive', 'negative']),
  quantity: z.coerce.number().positive(),
  unitCost: z.coerce.number().min(0).optional(),
  remarks: z.string().trim().max(500).optional(),
});

const createBatchSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  warehouseId: z.string().uuid().optional(),
  batchNumber: z.string().trim().min(1).max(100),
  manufacturingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  costPrice: z.coerce.number().min(0).optional(),
  quantity: z.coerce.number().min(0).default(0),
});

export function createInventoryRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new InventoryService(dbProvider);

  router.get('/', requirePermission('inventory:view'), async (req: Request, res: Response, next) => {
    try {
      const q = paginationQuerySchema
        .extend({
          warehouseId: z.string().uuid().optional(),
          lowStockOnly: z
            .string()
            .optional()
            .transform((v) => v === 'true'),
        })
        .parse(req.query);

      const data = await service.listInventory(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/movements',
    requirePermission('inventory:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = paginationQuerySchema
          .extend({
            productId: z.string().uuid().optional(),
            warehouseId: z.string().uuid().optional(),
            movementType: z.string().optional(),
          })
          .parse(req.query);

        const data = await service.listMovements(req.tenant!.organizationId, q);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/adjustments',
    requirePermission('inventory:adjust'),
    validateBody(adjustStockSchema),
    async (req: Request, res: Response, next) => {
      try {
        const movement = await service.adjustStock(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.body,
        );
        res.status(201).json({ success: true, data: movement });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/batches',
    requirePermission('inventory:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = paginationQuerySchema
          .extend({
            productId: z.string().uuid().optional(),
            warehouseId: z.string().uuid().optional(),
            nearExpiryDays: z.coerce.number().int().min(0).max(3650).optional(),
            expiredOnly: z
              .string()
              .optional()
              .transform((v) => v === 'true'),
            includeEmpty: z
              .string()
              .optional()
              .transform((v) => v === 'true'),
          })
          .parse(req.query);

        const data = await service.listBatches(req.tenant!.organizationId, q);
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/batches',
    requirePermission('inventory:adjust'),
    validateBody(createBatchSchema),
    async (req: Request, res: Response, next) => {
      try {
        const batch = await service.createManualBatch(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.body,
        );
        res.status(201).json({ success: true, data: batch });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
