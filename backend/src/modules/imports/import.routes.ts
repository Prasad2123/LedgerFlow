import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { ImportService } from './import.service.js';

const importPayloadSchema = z.object({
  entityType: z.enum(['products', 'customers', 'suppliers', 'opening_stock']),
  csvText: z.string().min(1).optional(),
  rows: z.array(z.record(z.string())).optional(),
}).refine((d) => Boolean(d.csvText) || (Boolean(d.rows) && d.rows!.length > 0), {
  message: 'Either csvText or rows array is required',
});

export function createImportRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new ImportService(dbProvider);

  router.post(
    '/preview',
    requirePermission('settings:manage'),
    validateBody(importPayloadSchema),
    async (req: Request, res: Response, next) => {
      try {
        const input = req.body.csvText ?? req.body.rows;
        const data = await service.previewImport(
          req.tenant!.organizationId,
          req.body.entityType,
          input,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/commit',
    requirePermission('settings:manage'),
    validateBody(importPayloadSchema),
    async (req: Request, res: Response, next) => {
      try {
        const input = req.body.csvText ?? req.body.rows;
        const data = await service.commitImport(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.body.entityType,
          input,
        );
        res.status(201).json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
