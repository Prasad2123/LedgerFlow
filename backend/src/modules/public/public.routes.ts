import crypto from 'node:crypto';
import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { partnerInquiries } from '../../database/schema.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { ConflictError } from '../../utils/errors.js';
import { DocumentShareService } from '../documents/documentShare.service.js';

const sanitizePlainText = (v: string) =>
  v
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const partnerInquirySchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(200).transform(sanitizePlainText),
  companyName: z.string().trim().min(2, 'Company or firm name is required').max(200).transform(sanitizePlainText),
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  phone: z
    .string()
    .trim()
    .max(30)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? sanitizePlainText(v) : null)),
  city: z
    .string()
    .trim()
    .max(120)
    .optional()
    .or(z.literal(''))
    .transform((v) => (v ? sanitizePlainText(v) : null)),
  partnerType: z
    .enum(['reseller', 'accountant_partner', 'implementation', 'technology'])
    .default('reseller'),
  message: z
    .string()
    .trim()
    .min(10, 'Please describe how you would like to partner with LedgerFlow')
    .max(2000)
    .transform((v) => v.replace(/[<>]/g, '').trim()),
});

export function createPublicRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const documentShareService = new DocumentShareService(dbProvider);

  const inquiryRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.NODE_ENV === 'test' ? 100 : 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many partnership enquiries received. Please try again in a few minutes.',
      },
    },
  });

  router.get('/config', (_req: Request, res: Response) => {
    res.json({
      success: true,
      data: {
        contactEmail: env.PUBLIC_CONTACT_EMAIL?.trim() || null,
        contactPhone: env.PUBLIC_CONTACT_PHONE?.trim() || null,
        contactLocation: env.PUBLIC_CONTACT_LOCATION?.trim() || null,
        pricingMode: 'custom_contact',
      },
    });
  });

  router.post(
    '/partner-inquiries',
    inquiryRateLimiter,
    validateBody(partnerInquirySchema),
    async (req: Request, res: Response, next) => {
      try {
        const body = req.body as z.infer<typeof partnerInquirySchema>;
        const ipRaw = req.ip || req.socket.remoteAddress || 'unknown';
        const ipHash = crypto.createHash('sha256').update(ipRaw).digest('hex');

        const created = await dbProvider.transaction(async (tx) => {
          const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
          const recentDuplicate = await tx
            .select({ id: partnerInquiries.id })
            .from(partnerInquiries)
            .where(
              and(
                eq(sql`lower(${partnerInquiries.email})`, body.email),
                gte(partnerInquiries.createdAt, dayAgo),
              ),
            )
            .orderBy(desc(partnerInquiries.createdAt))
            .limit(1);

          if (recentDuplicate.length > 0) {
            throw new ConflictError(
              'A partnership enquiry for this email has already been submitted recently. Our team will review it shortly.',
            );
          }

          const [row] = await tx
            .insert(partnerInquiries)
            .values({
              fullName: body.fullName,
              companyName: body.companyName,
              email: body.email,
              phone: body.phone,
              city: body.city,
              partnerType: body.partnerType,
              message: body.message,
              ipHash,
            })
            .returning({
              id: partnerInquiries.id,
              status: partnerInquiries.status,
              createdAt: partnerInquiries.createdAt,
            });

          return row;
        });

        logger.info({ inquiryId: created.id, partnerType: body.partnerType }, 'Partner inquiry recorded');
        res.status(201).json({
          success: true,
          data: {
            id: created.id,
            status: created.status,
            createdAt: created.createdAt,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/share/:token', async (req: Request, res: Response, next) => {
    try {
      const data = await documentShareService.getPublicDocumentByToken(String(req.params.token));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
