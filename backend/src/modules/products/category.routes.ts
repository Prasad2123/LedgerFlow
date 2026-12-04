import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { ProductService } from './product.service.js';

const categorySchema = z.object({
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().max(500).optional(),
});

const updateCategorySchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
});

export function createCategoryRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new ProductService(dbProvider);

  router.get('/', requirePermission('products:view'), async (req: Request, res: Response, next) => {
    try {
      const includeArchived = req.query.includeArchived === 'true';
      const data = await service.listCategories(req.tenant!.organizationId, includeArchived);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('products:create'),
    validateBody(categorySchema),
    async (req: Request, res: Response, next) => {
      try {
        const created = await service.createCategory(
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

  router.put(
    '/:id',
    requirePermission('products:update'),
    validateBody(updateCategorySchema),
    async (req: Request, res: Response, next) => {
      try {
        const updated = await service.updateCategory(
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

  router.delete(
    '/:id',
    requirePermission('products:update'),
    async (req: Request, res: Response, next) => {
      try {
        const archived = await service.archiveCategory(
          req.tenant!.organizationId,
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

