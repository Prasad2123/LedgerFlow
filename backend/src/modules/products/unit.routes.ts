import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { ProductService } from './product.service.js';

const unitSchema = z.object({
  name: z.string().trim().min(1).max(80),
  shortName: z.string().trim().min(1).max(20),
});

export function createUnitRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new ProductService(dbProvider);

  router.get('/', requirePermission('products:view'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.listUnits(req.tenant!.organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('products:create'),
    validateBody(unitSchema),
    async (req: Request, res: Response, next) => {
      try {
        const created = await service.createUnit(req.tenant!.organizationId, req.body);
        res.status(201).json({ success: true, data: created });
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    '/:id',
    requirePermission('products:update'),
    validateBody(unitSchema.partial().extend({ isActive: z.boolean().optional() })),
    async (req: Request, res: Response, next) => {
      try {
        const updated = await service.updateUnit(
          req.tenant!.organizationId,
          String(req.params.id),
          req.body,
        );
        res.json({ success: true, data: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

