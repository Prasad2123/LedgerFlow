import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/requirePermission.js';
import { validateBody } from '../../middleware/validate.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { toCsv } from '../reports/reports.service.js';
import { BooksService } from './books.service.js';

const createAccountSchema = z.object({
  code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(160),
  accountGroup: z.enum(['assets', 'liabilities', 'income', 'expenses', 'equity']),
  subGroup: z.string().trim().max(80).optional(),
  normalBalance: z.enum(['debit', 'credit']).optional(),
  openingBalance: z.coerce.number().optional().default(0),
  description: z.string().trim().max(500).optional(),
});

const createBankSchema = z.object({
  accountName: z.string().trim().min(2).max(150),
  accountType: z.enum(['bank', 'cash', 'upi']).default('bank'),
  bankName: z.string().trim().max(150).optional(),
  accountNumber: z.string().trim().max(80).optional(),
  ifscCode: z.string().trim().max(30).optional(),
  branch: z.string().trim().max(120).optional(),
  upiId: z.string().trim().max(120).optional(),
  openingBalance: z.coerce.number().optional().default(0),
  isDefault: z.boolean().optional().default(false),
});

const reconcileSchema = z.object({
  bankAccountId: z.string().uuid(),
  transactionType: z.enum(['payment', 'expense', 'journal']),
  transactionId: z.string().uuid(),
  statementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reconciled: z.boolean(),
});

const createJournalSchema = z.object({
  voucherDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  narration: z.string().trim().min(2).max(1000),
  lines: z
    .array(
      z.object({
        accountId: z.string().uuid(),
        customerId: z.string().uuid().nullable().optional(),
        supplierId: z.string().uuid().nullable().optional(),
        debitAmount: z.coerce.number().min(0),
        creditAmount: z.coerce.number().min(0),
        description: z.string().trim().max(300).optional(),
      }),
    )
    .min(2),
});

export function createBooksRouter(dbProvider: DatabaseProvider): Router {
  const router = Router();
  const service = new BooksService(dbProvider);

  // Account Directory
  router.get('/accounts', requirePermission('reports:view'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.listAccounts(req.tenant!.organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/accounts',
    requirePermission('settings:manage'),
    validateBody(createAccountSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createAccount(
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

  // Bank Accounts & Reconciliations
  router.get('/bank-accounts', requirePermission('payments:manage'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.listBankAccounts(req.tenant!.organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/bank-accounts',
    requirePermission('settings:manage'),
    validateBody(createBankSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createBankAccount(req.tenant!.organizationId, req.body);
        res.status(201).json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/bank-accounts/:id/transactions', requirePermission('payments:manage'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.getBankTransactions(req.tenant!.organizationId, String(req.params.id));
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/bank-reconciliations',
    requirePermission('payments:manage'),
    validateBody(reconcileSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.reconcileTransaction(
          req.tenant!.organizationId,
          req.auth!.userId,
          req.body,
        );
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    },
  );

  // Journal Vouchers
  router.get('/journals', requirePermission('reports:view'), async (req: Request, res: Response, next) => {
    try {
      const data = await service.listJournals(req.tenant!.organizationId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/journals',
    requirePermission('expenses:manage'),
    validateBody(createJournalSchema),
    async (req: Request, res: Response, next) => {
      try {
        const data = await service.createJournal(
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

  // Party & Cash Ledgers
  router.get('/ledger', requirePermission('reports:view'), async (req: Request, res: Response, next) => {
    try {
      const q = z
        .object({
          partyType: z.enum(['customer', 'supplier', 'cash', 'bank']),
          partyId: z.string().uuid().optional(),
          fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          format: z.enum(['json', 'csv']).optional().default('json'),
        })
        .parse(req.query);
      const data = await service.getPartyLedger(req.tenant!.organizationId, q);
      if (q.format === 'csv') {
        const csv = toCsv(
          ['Date', 'Voucher', 'Type', 'Particulars', 'Debit', 'Credit', 'Balance', 'Dr/Cr'],
          data.rows.map((r) => [
            r.date,
            r.voucherNumber,
            r.type,
            r.particulars,
            r.debit,
            r.credit,
            r.balance,
            r.balanceType,
          ]),
        );
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="ledger-${data.partyType}.csv"`);
        res.send(csv);
        return;
      }
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  // Live Financial Statements
  router.get('/financial-statements', requirePermission('reports:view'), async (req: Request, res: Response, next) => {
    try {
      const q = z
        .object({
          fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        })
        .parse(req.query);
      const data = await service.getFinancialStatements(req.tenant!.organizationId, q);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
