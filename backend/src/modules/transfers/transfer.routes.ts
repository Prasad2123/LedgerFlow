import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { TransferService } from './transfer.service.js';

const createTransferSchema = z.object({
  fromWarehouseId: z.string().uuid(),
  toWarehouseId: z.string().uuid(),
  transferDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dispatchImmediately: z.boolean().optional().default(false),
  notes: z.string().trim().max(1000).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        variantId: z.string().uuid().nullable().optional(),
        batchId: z.string().uuid().nullable().optional(),
        quantity: z.coerce.number().positive(),
      }),
    )
    .min(1),
});

export function createTransferRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new TransferService(dbProvider);

  router.get('/', requirePermission('inventory:view'), async (req: Request, res: Response, next) => {
    try {
      const q = paginationQuerySchema
        .extend({ status: z.string().optional() })
        .parse(req.query);
      const data = await service.listTransfers(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('transfers:manage'),
    validateBody(createTransferSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createTransfer(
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
    requirePermission('inventory:view'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.getTransferById(
          req.tenant!.organizationId,
          String(req.params.id),
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:id/dispatch',
    requirePermission('transfers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.dispatchTransfer(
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
    '/:id/receive',
    requirePermission('transfers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.receiveTransfer(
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
    '/:id/cancel',
    requirePermission('transfers:manage'),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.cancelTransfer(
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
