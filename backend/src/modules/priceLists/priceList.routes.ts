import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { PriceListService } from './priceList.service.js';

const priceListItemSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  minQuantity: z.coerce.number().positive().optional().default(1),
  customPrice: z.coerce.number().min(0).nullable().optional(),
  discountPercent: z.coerce.number().min(0).max(100).optional().default(0),
});

const createPriceListSchema = z.object({
  name: z.string().trim().min(1).max(150),
  customerId: z.string().uuid().nullable().optional(),
  items: z.array(priceListItemSchema).optional().default([]),
});

const updatePriceListSchema = createPriceListSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export function createPriceListRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new PriceListService(dbProvider);

  router.get('/', requirePermission('sales:view'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.listPriceLists(req.tenant!.organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('customers:manage'),
    validateBody(createPriceListSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createPriceList(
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
    requirePermission('sales:view'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.getPriceListById(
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
    validateBody(updatePriceListSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.updatePriceList(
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

  return router;
}
