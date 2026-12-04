import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import {
  accounts,
  bankAccounts,
  bankReconciliations,
  customers,
  journalVoucherLines,
  journalVouchers,
  organizations,
  suppliers,
} from '../../database/schema.js';
import type { AppDb, DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, NotFoundError } from '../../utils/errors.js';
import { dec, getFinancialYear, round2, todayIsoDate } from '../../utils/money.js';
import { assertNotPeriodLocked } from '../../utils/periodLock.js';
import { nextSequentialNumber } from '../../utils/sequences.js';

const DEFAULT_COA = [
  { code: '1001', name: 'Cash in Hand', accountGroup: 'assets', subGroup: 'Cash & Equivalents', normalBalance: 'debit' },
  { code: '1010', name: 'Bank Accounts', accountGroup: 'assets', subGroup: 'Bank', normalBalance: 'debit' },
  { code: '1100', name: 'Accounts Receivable (Sundry Debtors)', accountGroup: 'assets', subGroup: 'Receivables', normalBalance: 'debit' },
  { code: '1200', name: 'Inventory Stock Asset', accountGroup: 'assets', subGroup: 'Current Assets', normalBalance: 'debit' },
  { code: '1300', name: 'Input GST Credit', accountGroup: 'assets', subGroup: 'Taxes Recoverable', normalBalance: 'debit' },
  { code: '1310', name: 'TDS Receivable', accountGroup: 'assets', subGroup: 'Taxes Recoverable', normalBalance: 'debit' },
  { code: '2000', name: 'Accounts Payable (Sundry Creditors)', accountGroup: 'liabilities', subGroup: 'Payables', normalBalance: 'credit' },
  { code: '2100', name: 'Output GST Payable', accountGroup: 'liabilities', subGroup: 'Tax Liabilities', normalBalance: 'credit' },
  { code: '2110', name: 'TDS Payable', accountGroup: 'liabilities', subGroup: 'Tax Liabilities', normalBalance: 'credit' },
  { code: '3000', name: 'Owner Capital', accountGroup: 'equity', subGroup: 'Capital Account', normalBalance: 'credit' },
  { code: '3100', name: 'Opening & Retained Earnings', accountGroup: 'equity', subGroup: 'Reserves', normalBalance: 'credit' },
  { code: '4000', name: 'Sales Revenue', accountGroup: 'income', subGroup: 'Direct Income', normalBalance: 'credit' },
  { code: '4100', name: 'Other Income & Adjustments', accountGroup: 'income', subGroup: 'Indirect Income', normalBalance: 'credit' },
  { code: '5000', name: 'Cost of Goods Sold (COGS)', accountGroup: 'expenses', subGroup: 'Direct Expenses', normalBalance: 'debit' },
  { code: '5100', name: 'Operating & Admin Expenses', accountGroup: 'expenses', subGroup: 'Indirect Expenses', normalBalance: 'debit' },
] as const;

export class BooksService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  private async ensureDefaultAccounts(tx: AppDb, organizationId: string) {
    const existing = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.organizationId, organizationId))
      .limit(1);
    if (existing.length === 0) {
      await tx
        .insert(accounts)
        .values(
          DEFAULT_COA.map((a) => ({
            organizationId,
            code: a.code,
            name: a.name,
            accountGroup: a.accountGroup,
            subGroup: a.subGroup,
            normalBalance: a.normalBalance,
            isSystem: true,
          })),
        )
        .onConflictDoNothing();
    }
  }

  private async ensureDefaultCashBank(tx: AppDb, organizationId: string) {
    const existing = await tx
      .select({ id: bankAccounts.id })
      .from(bankAccounts)
      .where(and(eq(bankAccounts.organizationId, organizationId), isNull(bankAccounts.deletedAt)))
      .limit(1);
    if (existing.length === 0) {
      await tx.insert(bankAccounts).values({
        organizationId,
        accountName: 'Main Cash Register',
        accountType: 'cash',
        openingBalance: '0.00',
        isDefault: true,
      });
    }
  }

  // ---------- ACCOUNT DIRECTORY ----------

  async listAccounts(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await this.ensureDefaultAccounts(tx, organizationId);
      const items = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.organizationId, organizationId), isNull(accounts.deletedAt)))
        .orderBy(asc(accounts.code));
      return { items };
    });
  }

  async createAccount(
    organizationId: string,
    userId: string,
    input: {
      code: string;
      name: string;
      accountGroup: 'assets' | 'liabilities' | 'income' | 'expenses' | 'equity';
      subGroup?: string;
      normalBalance?: 'debit' | 'credit';
      openingBalance?: number;
      description?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const normal =
        input.normalBalance ||
        (input.accountGroup === 'assets' || input.accountGroup === 'expenses' ? 'debit' : 'credit');
      const [created] = await tx
        .insert(accounts)
        .values({
          organizationId,
          code: input.code.trim().toUpperCase(),
          name: input.name.trim(),
          accountGroup: input.accountGroup,
          subGroup: input.subGroup?.trim() || null,
          normalBalance: normal,
          openingBalance: round2(input.openingBalance ?? 0),
          description: input.description || null,
          isSystem: false,
        })
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'account.created',
        entityType: 'account',
        entityId: created.id,
        metadata: { code: created.code, name: created.name },
      });

      return created;
    });
  }

  // ---------- BANK ACCOUNTS & RECONCILIATION ----------

  async listBankAccounts(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await this.ensureDefaultCashBank(tx, organizationId);
      const rows = await tx
        .select()
        .from(bankAccounts)
        .where(and(eq(bankAccounts.organizationId, organizationId), isNull(bankAccounts.deletedAt)))
        .orderBy(desc(bankAccounts.isDefault), asc(bankAccounts.accountName));

      const enriched = await Promise.all(
        rows.map(async (b) => {
          const methodFilter =
            b.accountType === 'cash'
              ? sql`(p.bank_account_id = ${b.id} OR (p.bank_account_id IS NULL AND p.payment_method = 'cash'))`
              : b.accountType === 'upi'
                ? sql`(p.bank_account_id = ${b.id} OR (p.bank_account_id IS NULL AND p.payment_method = 'upi'))`
                : sql`(p.bank_account_id = ${b.id} OR (p.bank_account_id IS NULL AND p.payment_method IN ('bank_transfer', 'card', 'cheque')))`;

          const payRes = await tx.execute(sql`
            SELECT
              COALESCE(SUM(CASE WHEN direction = 'incoming' THEN amount ELSE 0 END), 0)::numeric(14,2) AS total_in,
              COALESCE(SUM(CASE WHEN direction = 'outgoing' THEN amount ELSE 0 END), 0)::numeric(14,2) AS total_out
            FROM payments p
            WHERE p.organization_id = ${organizationId}
              AND p.deleted_at IS NULL
              AND ${methodFilter}
          `);
          const expMethod =
            b.accountType === 'cash'
              ? sql`(e.bank_account_id = ${b.id} OR (e.bank_account_id IS NULL AND e.payment_method = 'cash'))`
              : sql`(e.bank_account_id = ${b.id} OR (e.bank_account_id IS NULL AND e.payment_method != 'cash'))`;
          const expRes = await tx.execute(sql`
            SELECT COALESCE(SUM(amount), 0)::numeric(14,2) AS total_exp
            FROM expenses e
            WHERE e.organization_id = ${organizationId}
              AND e.deleted_at IS NULL
              AND e.status = 'paid'
              AND ${expMethod}
          `);

          const pr = payRes.rows[0] as { total_in: string; total_out: string };
          const er = expRes.rows[0] as { total_exp: string };
          const currentBalance = round2(
            dec(b.openingBalance)
              .plus(dec(pr.total_in))
              .minus(dec(pr.total_out))
              .minus(dec(er.total_exp)),
          );
          return { ...b, currentBalance };
        }),
      );

      return { items: enriched };
    });
  }

  async createBankAccount(
    organizationId: string,
    input: {
      accountName: string;
      accountType: 'bank' | 'cash' | 'upi';
      bankName?: string;
      accountNumber?: string;
      ifscCode?: string;
      branch?: string;
      upiId?: string;
      openingBalance?: number;
      isDefault?: boolean;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      if (input.isDefault) {
        await tx
          .update(bankAccounts)
          .set({ isDefault: false })
          .where(eq(bankAccounts.organizationId, organizationId));
      }
      const [created] = await tx
        .insert(bankAccounts)
        .values({
          organizationId,
          accountName: input.accountName.trim(),
          accountType: input.accountType,
          bankName: input.bankName || null,
          accountNumber: input.accountNumber || null,
          ifscCode: input.ifscCode?.toUpperCase() || null,
          branch: input.branch || null,
          upiId: input.upiId || null,
          openingBalance: round2(input.openingBalance ?? 0),
          isDefault: Boolean(input.isDefault),
        })
        .returning();
      return created;
    });
  }

  async getBankTransactions(organizationId: string, bankAccountId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [acc] = await tx
        .select()
        .from(bankAccounts)
        .where(
          and(
            eq(bankAccounts.id, bankAccountId),
            eq(bankAccounts.organizationId, organizationId),
            isNull(bankAccounts.deletedAt),
          ),
        )
        .limit(1);
      if (!acc) throw new NotFoundError('Bank/cash account not found');

      const txRes = await tx.execute(sql`
        SELECT
          'payment'::text AS transaction_type,
          p.id AS transaction_id,
          p.payment_number AS reference_number,
          p.payment_date::text AS tx_date,
          CASE WHEN p.direction = 'incoming' THEN p.amount ELSE 0 END::numeric(14,2)::text AS debit_in,
          CASE WHEN p.direction = 'outgoing' THEN p.amount ELSE 0 END::numeric(14,2)::text AS credit_out,
          p.payment_method AS mode,
          COALESCE(p.notes, p.party_type) AS description,
          br.statement_date::text AS reconciled_statement_date,
          br.reconciled_at::text AS reconciled_at
        FROM payments p
        LEFT JOIN bank_reconciliations br
          ON br.organization_id = p.organization_id
         AND br.transaction_type = 'payment'
         AND br.transaction_id = p.id
         AND br.bank_account_id = ${bankAccountId}
        WHERE p.organization_id = ${organizationId}
          AND p.deleted_at IS NULL
          AND (
            p.bank_account_id = ${bankAccountId}
            OR (
              p.bank_account_id IS NULL AND (
                (${acc.accountType} = 'cash' AND p.payment_method = 'cash')
                OR (${acc.accountType} = 'upi' AND p.payment_method = 'upi')
                OR (${acc.accountType} = 'bank' AND p.payment_method IN ('bank_transfer', 'card', 'cheque'))
              )
            )
          )
        UNION ALL
        SELECT
          'expense'::text AS transaction_type,
          e.id AS transaction_id,
          e.expense_number AS reference_number,
          e.expense_date::text AS tx_date,
          '0.00'::text AS debit_in,
          e.amount::numeric(14,2)::text AS credit_out,
          e.payment_method AS mode,
          COALESCE(e.vendor_payee, e.description, 'Operating Expense') AS description,
          br.statement_date::text AS reconciled_statement_date,
          br.reconciled_at::text AS reconciled_at
        FROM expenses e
        LEFT JOIN bank_reconciliations br
          ON br.organization_id = e.organization_id
         AND br.transaction_type = 'expense'
         AND br.transaction_id = e.id
         AND br.bank_account_id = ${bankAccountId}
        WHERE e.organization_id = ${organizationId}
          AND e.deleted_at IS NULL
          AND e.status = 'paid'
          AND (
            e.bank_account_id = ${bankAccountId}
            OR (
              e.bank_account_id IS NULL AND (
                (${acc.accountType} = 'cash' AND e.payment_method = 'cash')
                OR (${acc.accountType} = 'upi' AND e.payment_method = 'upi')
                OR (${acc.accountType} = 'bank' AND e.payment_method IN ('bank_transfer', 'card', 'other'))
              )
            )
          )
        ORDER BY tx_date DESC
        LIMIT 200
      `);

      return { account: acc, transactions: txRes.rows };
    });
  }

  async reconcileTransaction(
    organizationId: string,
    userId: string,
    input: {
      bankAccountId: string;
      transactionType: 'payment' | 'expense' | 'journal';
      transactionId: string;
      statementDate?: string;
      reconciled: boolean;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      if (!input.reconciled) {
        await tx
          .delete(bankReconciliations)
          .where(
            and(
              eq(bankReconciliations.organizationId, organizationId),
              eq(bankReconciliations.bankAccountId, input.bankAccountId),
              eq(bankReconciliations.transactionType, input.transactionType),
              eq(bankReconciliations.transactionId, input.transactionId),
            ),
          );
        return { reconciled: false };
      }

      await tx
        .insert(bankReconciliations)
        .values({
          organizationId,
          bankAccountId: input.bankAccountId,
          transactionType: input.transactionType,
          transactionId: input.transactionId,
          statementDate: input.statementDate || todayIsoDate(),
          reconciledBy: userId,
        })
        .onConflictDoNothing();

      return { reconciled: true };
    });
  }

  // ---------- JOURNAL VOUCHERS ----------

  async listJournals(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await this.ensureDefaultAccounts(tx, organizationId);
      const headers = await tx
        .select()
        .from(journalVouchers)
        .where(and(eq(journalVouchers.organizationId, organizationId), isNull(journalVouchers.deletedAt)))
        .orderBy(desc(journalVouchers.voucherDate), desc(journalVouchers.createdAt))
        .limit(100);

      const items = await Promise.all(
        headers.map(async (v) => {
          const lines = await tx
            .select({
              id: journalVoucherLines.id,
              accountId: journalVoucherLines.accountId,
              accountName: accounts.name,
              accountCode: accounts.code,
              customerId: journalVoucherLines.customerId,
              supplierId: journalVoucherLines.supplierId,
              debitAmount: journalVoucherLines.debitAmount,
              creditAmount: journalVoucherLines.creditAmount,
              description: journalVoucherLines.description,
            })
            .from(journalVoucherLines)
            .innerJoin(accounts, eq(accounts.id, journalVoucherLines.accountId))
            .where(eq(journalVoucherLines.voucherId, v.id));
          return { ...v, lines };
        }),
      );

      return { items };
    });
  }

  async createJournal(
    organizationId: string,
    userId: string,
    input: {
      voucherDate?: string;
      narration: string;
      lines: Array<{
        accountId: string;
        customerId?: string | null;
        supplierId?: string | null;
        debitAmount: number;
        creditAmount: number;
        description?: string;
      }>;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      if (!input.lines || input.lines.length < 2) {
        throw new BadRequestError('Journal voucher requires at least two double-entry lines');
      }

      const voucherDate = input.voucherDate || todayIsoDate();
      await assertNotPeriodLocked(tx, organizationId, voucherDate);

      let totalDebit = dec(0);
      let totalCredit = dec(0);
      for (const l of input.lines) {
        if (l.debitAmount > 0 && l.creditAmount > 0) {
          throw new BadRequestError('A line cannot have both Debit and Credit amounts');
        }
        if (l.debitAmount === 0 && l.creditAmount === 0) {
          throw new BadRequestError('Each journal line must have either Debit or Credit > 0');
        }
        totalDebit = totalDebit.plus(dec(l.debitAmount));
        totalCredit = totalCredit.plus(dec(l.creditAmount));
      }

      if (!totalDebit.gt(0) || round2(totalDebit) !== round2(totalCredit)) {
        throw new BadRequestError(
          `Double-entry mismatch: Total Debit (${round2(totalDebit)}) must equal Total Credit (${round2(totalCredit)})`,
        );
      }

      const [org] = await tx
        .select({ fyStart: organizations.financialYearStartMonth })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const fy = getFinancialYear(voucherDate, org?.fyStart ?? 4);
      const voucherNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'journal',
        financialYear: fy,
        prefix: 'JV',
      });

      const [created] = await tx
        .insert(journalVouchers)
        .values({
          organizationId,
          voucherNumber,
          voucherDate,
          narration: input.narration.trim(),
          totalDebit: round2(totalDebit),
          totalCredit: round2(totalCredit),
          status: 'posted',
          createdBy: userId,
        })
        .returning();

      const insertedLines = await tx
        .insert(journalVoucherLines)
        .values(
          input.lines.map((l) => ({
            organizationId,
            voucherId: created.id,
            accountId: l.accountId,
            customerId: l.customerId ?? null,
            supplierId: l.supplierId ?? null,
            debitAmount: round2(l.debitAmount),
            creditAmount: round2(l.creditAmount),
            description: l.description || null,
          })),
        )
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'journal.created',
        entityType: 'journal_voucher',
        entityId: created.id,
        metadata: { voucherNumber, totalDebit: round2(totalDebit) },
      });

      return { ...created, lines: insertedLines };
    });
  }

  // ---------- PARTY & CASH LEDGER STATEMENT ----------

  async getPartyLedger(
    organizationId: string,
    query: {
      partyType: 'customer' | 'supplier' | 'cash' | 'bank';
      partyId?: string;
      fromDate?: string;
      toDate?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const fromDate = query.fromDate || '2000-01-01';
      const toDate = query.toDate || todayIsoDate();

      let partyName = '';
      let openingBalance = dec(0);
      const entries: Array<{
        date: string;
        voucherNumber: string;
        type: string;
        particulars: string;
        debit: number;
        credit: number;
      }> = [];

      if (query.partyType === 'customer') {
        if (!query.partyId) throw new BadRequestError('Customer ID required');
        const [cust] = await tx
          .select()
          .from(customers)
          .where(and(eq(customers.id, query.partyId), eq(customers.organizationId, organizationId)))
          .limit(1);
        if (!cust) throw new NotFoundError('Customer not found');
        partyName = cust.name;
        openingBalance = dec(cust.openingBalance || 0);

        const invRes = await tx.execute(sql`
          SELECT invoice_date::text AS d, invoice_number AS num, doc_type, grand_total::numeric(14,2)::text AS amt
          FROM sales_invoices
          WHERE organization_id = ${organizationId}
            AND customer_id = ${cust.id}
            AND deleted_at IS NULL
            AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
            AND status IN ('finalized', 'partially_paid', 'paid')
        `);
        for (const r of invRes.rows) {
          entries.push({
            date: String(r.d),
            voucherNumber: String(r.num),
            type: String(r.doc_type).toUpperCase(),
            particulars: `Sales Document ${r.num}`,
            debit: Number(r.amt),
            credit: 0,
          });
        }

        const cnRes = await tx.execute(sql`
          SELECT issue_date::text AS d, credit_note_number AS num, total_amount::numeric(14,2)::text AS amt
          FROM credit_notes
          WHERE organization_id = ${organizationId}
            AND customer_id = ${cust.id}
            AND deleted_at IS NULL
            AND status != 'void'
        `);
        for (const r of cnRes.rows) {
          entries.push({
            date: String(r.d),
            voucherNumber: String(r.num),
            type: 'CREDIT NOTE',
            particulars: `Credit Note ${r.num}`,
            debit: 0,
            credit: Number(r.amt),
          });
        }

        const payRes = await tx.execute(sql`
          SELECT payment_date::text AS d, payment_number AS num, direction, payment_method, amount::numeric(14,2)::text AS amt
          FROM payments
          WHERE organization_id = ${organizationId}
            AND customer_id = ${cust.id}
            AND deleted_at IS NULL
        `);
        for (const r of payRes.rows) {
          const isIncoming = String(r.direction) === 'incoming';
          entries.push({
            date: String(r.d),
            voucherNumber: String(r.num),
            type: isIncoming ? 'RECEIPT' : 'REFUND',
            particulars: `${isIncoming ? 'Receipt' : 'Refund'} via ${String(r.payment_method).toUpperCase()}`,
            debit: isIncoming ? 0 : Number(r.amt),
            credit: isIncoming ? Number(r.amt) : 0,
          });
        }

        const tdsRes = await tx.execute(sql`
          SELECT entry_date::text AS d, entry_number AS num, section_code, tds_amount::numeric(14,2)::text AS amt
          FROM tds_entries
          WHERE organization_id = ${organizationId}
            AND customer_id = ${cust.id}
            AND deleted_at IS NULL
        `);
        for (const r of tdsRes.rows) {
          entries.push({
            date: String(r.d),
            voucherNumber: String(r.num),
            type: 'TDS',
            particulars: `Customer TDS u/s ${r.section_code}`,
            debit: 0,
            credit: Number(r.amt),
          });
        }
      } else if (query.partyType === 'supplier') {
        if (!query.partyId) throw new BadRequestError('Supplier ID required');
        const [sup] = await tx
          .select()
          .from(suppliers)
          .where(and(eq(suppliers.id, query.partyId), eq(suppliers.organizationId, organizationId)))
          .limit(1);
        if (!sup) throw new NotFoundError('Supplier not found');
        partyName = sup.name;
        openingBalance = dec(sup.openingBalance || 0).negated();

        const purRes = await tx.execute(sql`
          SELECT purchase_date::text AS d, purchase_number AS num, grand_total::numeric(14,2)::text AS amt
          FROM purchases
          WHERE organization_id = ${organizationId}
            AND supplier_id = ${sup.id}
            AND deleted_at IS NULL
            AND status IN ('received', 'partially_paid', 'paid')
        `);
        for (const r of purRes.rows) {
          entries.push({
            date: String(r.d),
            voucherNumber: String(r.num),
            type: 'PURCHASE',
            particulars: `Purchase Bill ${r.num}`,
            debit: 0,
            credit: Number(r.amt),
          });
        }

        const dnRes = await tx.execute(sql`
          SELECT issue_date::text AS d, debit_note_number AS num, total_amount::numeric(14,2)::text AS amt
          FROM debit_notes
          WHERE organization_id = ${organizationId}
            AND supplier_id = ${sup.id}
            AND deleted_at IS NULL
            AND status != 'void'
        `);
        for (const r of dnRes.rows) {
          entries.push({
            date: String(r.d),
            voucherNumber: String(r.num),
            type: 'DEBIT NOTE',
            particulars: `Debit Note ${r.num}`,
            debit: Number(r.amt),
            credit: 0,
          });
        }

        const payRes = await tx.execute(sql`
          SELECT payment_date::text AS d, payment_number AS num, direction, payment_method, amount::numeric(14,2)::text AS amt
          FROM payments
          WHERE organization_id = ${organizationId}
            AND supplier_id = ${sup.id}
            AND deleted_at IS NULL
        `);
        for (const r of payRes.rows) {
          const isOutgoing = String(r.direction) === 'outgoing';
          entries.push({
            date: String(r.d),
            voucherNumber: String(r.num),
            type: isOutgoing ? 'PAYOUT' : 'SUPPLIER REFUND',
            particulars: `${isOutgoing ? 'Payout' : 'Refund'} via ${String(r.payment_method).toUpperCase()}`,
            debit: isOutgoing ? Number(r.amt) : 0,
            credit: isOutgoing ? 0 : Number(r.amt),
          });
        }
      } else {
        // Cash or Bank Ledger
        await this.ensureDefaultCashBank(tx, organizationId);
        let bankAcc: typeof bankAccounts.$inferSelect | undefined;
        if (query.partyId) {
          const [b] = await tx
            .select()
            .from(bankAccounts)
            .where(and(eq(bankAccounts.id, query.partyId), eq(bankAccounts.organizationId, organizationId)))
            .limit(1);
          bankAcc = b;
        } else {
          const [b] = await tx
            .select()
            .from(bankAccounts)
            .where(
              and(
                eq(bankAccounts.organizationId, organizationId),
                eq(bankAccounts.accountType, query.partyType === 'cash' ? 'cash' : 'bank'),
              ),
            )
            .limit(1);
          bankAcc = b;
        }
        partyName = bankAcc?.accountName || (query.partyType === 'cash' ? 'Cash Book' : 'Bank Book');
        openingBalance = dec(bankAcc?.openingBalance || 0);

        const isCash = (bankAcc?.accountType || query.partyType) === 'cash';
        const payRes = await tx.execute(sql`
          SELECT payment_date::text AS d, payment_number AS num, direction, payment_method, amount::numeric(14,2)::text AS amt, COALESCE(notes, party_type) AS desc_txt
          FROM payments
          WHERE organization_id = ${organizationId}
            AND deleted_at IS NULL
            AND (
              ${bankAcc ? sql`bank_account_id = ${bankAcc.id} OR (bank_account_id IS NULL AND` : sql`(`}
              ${isCash ? sql`payment_method = 'cash'` : sql`payment_method != 'cash'`}
              ${bankAcc ? sql`)` : sql``}
            )
        `);
        for (const r of payRes.rows) {
          const isIncoming = String(r.direction) === 'incoming';
          entries.push({
            date: String(r.d),
            voucherNumber: String(r.num),
            type: isIncoming ? 'RECEIPT' : 'PAYMENT',
            particulars: String(r.desc_txt),
            debit: isIncoming ? Number(r.amt) : 0,
            credit: isIncoming ? 0 : Number(r.amt),
          });
        }

        const expRes = await tx.execute(sql`
          SELECT expense_date::text AS d, expense_number AS num, amount::numeric(14,2)::text AS amt, COALESCE(vendor_payee, description, 'Expense') AS desc_txt
          FROM expenses
          WHERE organization_id = ${organizationId}
            AND deleted_at IS NULL
            AND status = 'paid'
            AND ${isCash ? sql`payment_method = 'cash'` : sql`payment_method != 'cash'`}
        `);
        for (const r of expRes.rows) {
          entries.push({
            date: String(r.d),
            voucherNumber: String(r.num),
            type: 'EXPENSE',
            particulars: String(r.desc_txt),
            debit: 0,
            credit: Number(r.amt),
          });
        }
      }

      entries.sort((a, b) => a.date.localeCompare(b.date));

      // Roll prior entries into openingBalance for requested fromDate window
      let running = openingBalance;
      const inRangeRows: Array<{
        date: string;
        voucherNumber: string;
        type: string;
        particulars: string;
        debit: string;
        credit: string;
        balance: string;
        balanceType: 'Dr' | 'Cr';
      }> = [];

      let periodOpening = running;
      let passedStart = false;
      for (const e of entries) {
        if (e.date < fromDate) {
          running = running.plus(e.debit).minus(e.credit);
          periodOpening = running;
          continue;
        }
        if (e.date > toDate) continue;
        if (!passedStart) {
          periodOpening = running;
          passedStart = true;
        }
        running = running.plus(e.debit).minus(e.credit);
        inRangeRows.push({
          date: e.date,
          voucherNumber: e.voucherNumber,
          type: e.type,
          particulars: e.particulars,
          debit: round2(e.debit),
          credit: round2(e.credit),
          balance: round2(running.abs()),
          balanceType: running.gte(0) ? 'Dr' : 'Cr',
        });
      }

      return {
        partyType: query.partyType,
        partyName,
        fromDate,
        toDate,
        openingBalance: round2(periodOpening.abs()),
        openingType: periodOpening.gte(0) ? ('Dr' as const) : ('Cr' as const),
        closingBalance: round2(running.abs()),
        closingType: running.gte(0) ? ('Dr' as const) : ('Cr' as const),
        rows: inRangeRows,
      };
    });
  }

  // ---------- LIVE FINANCIAL STATEMENTS ----------

  async getFinancialStatements(
    organizationId: string,
    query: { fromDate?: string; toDate?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await this.ensureDefaultAccounts(tx, organizationId);
      const today = todayIsoDate();
      const fromDate = query.fromDate || `${today.slice(0, 4)}-04-01`;
      const toDate = query.toDate || today;

      const salesRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS net_sales,
          COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS output_tax,
          COALESCE(SUM(cost_total), 0)::numeric(14,2) AS cogs,
          COALESCE(SUM(balance_due), 0)::numeric(14,2) AS ar_invoices
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND status IN ('finalized', 'partially_paid', 'paid')
          AND invoice_date <= ${toDate}
      `);

      const salesPeriodRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS period_sales,
          COALESCE(SUM(cost_total), 0)::numeric(14,2) AS period_cogs
        FROM sales_invoices
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
          AND status IN ('finalized', 'partially_paid', 'paid')
          AND invoice_date >= ${fromDate}
          AND invoice_date <= ${toDate}
      `);

      const purRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS input_tax,
          COALESCE(SUM(balance_due), 0)::numeric(14,2) AS ap_purchases
        FROM purchases
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND status IN ('received', 'partially_paid', 'paid')
          AND purchase_date <= ${toDate}
      `);

      const expRes = await tx.execute(sql`
        SELECT COALESCE(SUM(amount), 0)::numeric(14,2) AS total_expenses
        FROM expenses
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND status != 'cancelled'
          AND expense_date >= ${fromDate}
          AND expense_date <= ${toDate}
      `);

      const invValRes = await tx.execute(sql`
        SELECT COALESCE(SUM(sb.quantity * GREATEST(sb.avg_cost, p.purchase_price)), 0)::numeric(14,2) AS stock_value
        FROM stock_balances sb
        INNER JOIN products p ON p.id = sb.product_id
        WHERE sb.organization_id = ${organizationId}
          AND p.deleted_at IS NULL
      `);

      const cashBankRes = await tx.execute(sql`
        SELECT
          COALESCE((SELECT SUM(opening_balance) FROM bank_accounts WHERE organization_id = ${organizationId} AND deleted_at IS NULL), 0)
          + COALESCE((SELECT SUM(CASE WHEN direction = 'incoming' THEN amount ELSE -amount END) FROM payments WHERE organization_id = ${organizationId} AND deleted_at IS NULL AND payment_date <= ${toDate}), 0)
          - COALESCE((SELECT SUM(amount) FROM expenses WHERE organization_id = ${organizationId} AND deleted_at IS NULL AND status = 'paid' AND expense_date <= ${toDate}), 0)
          AS cash_bank_total
      `);

      const tdsRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(CASE WHEN direction = 'receivable' THEN tds_amount ELSE 0 END), 0)::numeric(14,2) AS tds_rec,
          COALESCE(SUM(CASE WHEN direction = 'payable' THEN tds_amount ELSE 0 END), 0)::numeric(14,2) AS tds_pay
        FROM tds_entries
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND entry_date <= ${toDate}
      `);

      const jvRes = await tx.execute(sql`
        SELECT
          a.code,
          a.name,
          a.account_group,
          a.normal_balance,
          a.opening_balance,
          COALESCE(SUM(jvl.debit_amount), 0)::numeric(14,2) AS jv_debit,
          COALESCE(SUM(jvl.credit_amount), 0)::numeric(14,2) AS jv_credit
        FROM accounts a
        LEFT JOIN journal_voucher_lines jvl ON jvl.account_id = a.id
        LEFT JOIN journal_vouchers jv ON jv.id = jvl.voucher_id AND jv.deleted_at IS NULL AND jv.status = 'posted' AND jv.voucher_date <= ${toDate}
        WHERE a.organization_id = ${organizationId}
          AND a.deleted_at IS NULL
        GROUP BY a.id
        ORDER BY a.code ASC
      `);

      const s = salesRes.rows[0] as Record<string, string>;
      const sp = salesPeriodRes.rows[0] as Record<string, string>;
      const pu = purRes.rows[0] as Record<string, string>;
      const ex = expRes.rows[0] as Record<string, string>;
      const iv = invValRes.rows[0] as Record<string, string>;
      const cb = cashBankRes.rows[0] as Record<string, string>;
      const tds = tdsRes.rows[0] as Record<string, string>;

      const periodSales = dec(sp.period_sales);
      const periodCogs = dec(sp.period_cogs);
      const periodExpenses = dec(ex.total_expenses);
      const grossProfit = periodSales.minus(periodCogs);
      const netProfit = grossProfit.minus(periodExpenses);

      const assets = [
        { label: 'Cash & Bank Balances', amount: round2(dec(cb.cash_bank_total)) },
        { label: 'Accounts Receivable', amount: round2(dec(s.ar_invoices)) },
        { label: 'Inventory Valuation', amount: round2(dec(iv.stock_value)) },
        { label: 'Input GST & TDS Receivable', amount: round2(dec(pu.input_tax).plus(dec(tds.tds_rec))) },
      ];
      const totalAssets = assets.reduce((acc, a) => acc.plus(dec(a.amount)), dec(0));

      const liabilities = [
        { label: 'Accounts Payable', amount: round2(dec(pu.ap_purchases)) },
        { label: 'Output GST Payable', amount: round2(dec(s.output_tax)) },
        { label: 'TDS Payable', amount: round2(dec(tds.tds_pay)) },
      ];
      const totalLiabilities = liabilities.reduce((acc, l) => acc.plus(dec(l.amount)), dec(0));

      // Balancing Equity / Capital Adjustment reflects historical opening stock/capital
      const totalEquity = totalAssets.minus(totalLiabilities);
      const priorRetained = totalEquity.minus(netProfit);

      // Construct Trial Balance rows combining operational balances + posted journal lines
      const trialBalanceRows = [
        { code: '1001', name: 'Cash & Bank Balances', group: 'assets', debit: dec(cb.cash_bank_total).gte(0) ? round2(dec(cb.cash_bank_total)) : '0.00', credit: dec(cb.cash_bank_total).lt(0) ? round2(dec(cb.cash_bank_total).abs()) : '0.00' },
        { code: '1100', name: 'Accounts Receivable', group: 'assets', debit: round2(dec(s.ar_invoices)), credit: '0.00' },
        { code: '1200', name: 'Inventory Stock Asset', group: 'assets', debit: round2(dec(iv.stock_value)), credit: '0.00' },
        { code: '1300', name: 'Input GST & TDS Receivable', group: 'assets', debit: round2(dec(pu.input_tax).plus(dec(tds.tds_rec))), credit: '0.00' },
        { code: '2000', name: 'Accounts Payable', group: 'liabilities', debit: '0.00', credit: round2(dec(pu.ap_purchases)) },
        { code: '2100', name: 'Output GST & TDS Payable', group: 'liabilities', debit: '0.00', credit: round2(dec(s.output_tax).plus(dec(tds.tds_pay))) },
        { code: '4000', name: 'Sales Revenue (Period)', group: 'income', debit: '0.00', credit: round2(periodSales) },
        { code: '5000', name: 'Cost of Goods Sold (Period)', group: 'expenses', debit: round2(periodCogs), credit: '0.00' },
        { code: '5100', name: 'Operating Expenses (Period)', group: 'expenses', debit: round2(periodExpenses), credit: '0.00' },
        {
          code: '3000',
          name: 'Capital & Retained Balancing Equity',
          group: 'equity',
          debit: priorRetained.lt(0) ? round2(priorRetained.abs()) : '0.00',
          credit: priorRetained.gte(0) ? round2(priorRetained) : '0.00',
        },
      ];

      // Include custom accounts that have journal activity
      for (const row of jvRes.rows) {
        const jd = dec(String(row.jv_debit));
        const jc = dec(String(row.jv_credit));
        if (jd.gt(0) || jc.gt(0)) {
          const net = jd.minus(jc);
          trialBalanceRows.push({
            code: `${String(row.code)} (JV)`,
            name: `${String(row.name)} [Journal]`,
            group: String(row.account_group),
            debit: net.gte(0) ? round2(net) : '0.00',
            credit: net.lt(0) ? round2(net.abs()) : '0.00',
          });
        }
      }

      const tbTotalDebit = trialBalanceRows.reduce((a, r) => a.plus(dec(r.debit)), dec(0));
      const tbTotalCredit = trialBalanceRows.reduce((a, r) => a.plus(dec(r.credit)), dec(0));

      return {
        dateRange: { fromDate, toDate },
        trialBalance: {
          rows: trialBalanceRows,
          totalDebit: round2(tbTotalDebit),
          totalCredit: round2(tbTotalCredit),
        },
        profitAndLoss: {
          revenue: round2(periodSales),
          cogs: round2(periodCogs),
          grossProfit: round2(grossProfit),
          operatingExpenses: round2(periodExpenses),
          netProfit: round2(netProfit),
        },
        balanceSheet: {
          assets,
          totalAssets: round2(totalAssets),
          liabilities,
          totalLiabilities: round2(totalLiabilities),
          equity: [
            { label: 'Capital & Opening Equity', amount: round2(priorRetained) },
            { label: 'Current Period Net Profit', amount: round2(netProfit) },
          ],
          totalEquity: round2(totalEquity),
          totalLiabilitiesAndEquity: round2(totalLiabilities.plus(totalEquity)),
        },
      };
    });
  }
}
