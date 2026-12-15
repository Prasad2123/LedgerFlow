import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { WarehouseService } from './warehouse.service.js';

const createWarehouseSchema = z.object({
  name: z.string().trim().min(1).max(150),
  code: z.string().trim().min(1).max(40),
  address: z.string().trim().max(500).nullable().optional(),
  contactPerson: z.string().trim().max(150).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  isDefault: z.boolean().optional().default(false),
});

const updateWarehouseSchema = createWarehouseSchema.partial().extend({
  isActive: z.boolean().optional(),
});

const linkInventorySchema = z.object({
  targetBusinessId: z.string().uuid(),
  isDefault: z.boolean().optional().default(false),
  accessMode: z.enum(['read_write', 'sell_only', 'read_only']).optional().default('read_write'),
});

export function createWarehouseRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new WarehouseService(dbProvider);

  router.get('/owner-pool', requirePermission('warehouses:manage'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.getOwnerInventoryPool(req.tenant!.organizationId, req.auth!.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.get('/', requirePermission('inventory:view'), async (req: Request, res: Response, next) => {
    try {
      const includeInactive = req.query.includeInactive === 'true';
      const data = await service.listWarehouses(req.tenant!.organizationId, includeInactive);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('warehouses:manage'),
    validateBody(createWarehouseSchema),
    async (req: Request, res: Response, next) => {
      try {
        const wh = await service.createWarehouse(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.body,
        );
        res.status(201).json({ success: true, data: wh });
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/:id',
    requirePermission('warehouses:manage'),
    validateBody(updateWarehouseSchema),
    async (req: Request, res: Response, next) => {
      try {
        const wh = await service.updateWarehouse(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          req.body,
        );
        res.json({ success: true, data: wh });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/:id',
    requirePermission('warehouses:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const wh = await service.archiveWarehouse(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
        );
        res.json({ success: true, data: wh });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:id/links',
    requirePermission('warehouses:manage'),
    validateBody(linkInventorySchema),
    async (req: Request, res: Response, next) => {
      try {
        const link = await service.linkInventoryToBusiness(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          req.body,
        );
        res.status(201).json({ success: true, data: link });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/:id/links/:businessId',
    requirePermission('warehouses:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const result = await service.unlinkInventoryFromBusiness(
          req.tenant!.organizationId,
          req.auth!.userId,
          String(req.params.id),
          String(req.params.businessId),
        );
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:id/stock',
    requirePermission('inventory:view'),
    async (req: Request, res: Response, next) => {
      try {
        const q = paginationQuerySchema.parse(req.query);
        const data = await service.getWarehouseStock(
          req.tenant!.organizationId,
          String(req.params.id),
          q,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
