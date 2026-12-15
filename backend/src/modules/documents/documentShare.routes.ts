import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { DocumentShareService, SHARE_DOCUMENT_TYPES } from './documentShare.service.js';

const createShareLinkSchema = z.object({
  documentType: z.enum(SHARE_DOCUMENT_TYPES),
  documentId: z.string().uuid('Invalid document ID'),
});

export function createDocumentShareRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new DocumentShareService(dbProvider);

  router.post(
    '/share-link',
    validateBody(createShareLinkSchema),
    async (req: Request, res: Response, next) => {
      try {
        const body = req.body as z.infer<typeof createShareLinkSchema>;
        const data = await service.createShareLink(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.tenant!.permissions,
          req.tenant!.isOwner,
          body,
        );
        res.status(201).json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
