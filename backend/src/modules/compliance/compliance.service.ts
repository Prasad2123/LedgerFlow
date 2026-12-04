import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import {
  ewayBills,
  gstPortalRecords,
  organizations,
  paymentFollowupRules,
  purchases,
  salesInvoices,
} from '../../database/schema.js';
import type { AppDb, DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { NotFoundError } from '../../utils/errors.js';
import { dec, round2, todayIsoDate } from '../../utils/money.js';

const DEFAULT_FOLLOWUP_RULES = [
  {
    name: '3 Days Before Due Date',
    triggerType: 'before_due',
    daysOffset: 3,
    channel: 'both',
    subjectTemplate: 'Payment Reminder: Invoice {{invoiceNumber}} due soon',
    messageTemplate:
      'Hello {{customerName}}, friendly reminder that Invoice {{invoiceNumber}} for {{amount}} is due on {{dueDate}}. Thank you for your business!',
  },
  {
    name: 'On Due Date',
    triggerType: 'on_due',
    daysOffset: 0,
    channel: 'both',
    subjectTemplate: 'Payment Due Today: Invoice {{invoiceNumber}}',
    messageTemplate:
      'Hello {{customerName}}, Invoice {{invoiceNumber}} with balance {{amount}} is due today ({{dueDate}}). Kindly share payment confirmation.',
  },
  {
    name: '7 Days Overdue',
    triggerType: 'after_due',
    daysOffset: 7,
    channel: 'email',
    subjectTemplate: 'Overdue Notice: Invoice {{invoiceNumber}}',
    messageTemplate:
      'Dear {{customerName}}, Invoice {{invoiceNumber}} ({{amount}}) is overdue since {{dueDate}}. Please arrange settlement at your earliest convenience.',
  },
] as const;

export class ComplianceService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  private async ensureFollowupRules(tx: AppDb, organizationId: string) {
    const existing = await tx
      .select({ id: paymentFollowupRules.id })
      .from(paymentFollowupRules)
      .where(eq(paymentFollowupRules.organizationId, organizationId))
      .limit(1);
    if (existing.length === 0) {
      await tx.insert(paymentFollowupRules).values(
        DEFAULT_FOLLOWUP_RULES.map((r) => ({
          organizationId,
          ...r,
        })),
      );
    }
  }

  // ---------- E-WAY DISPATCH ----------

  async listEwayBills(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const bills = await tx
        .select({
          eway: ewayBills,
          invoiceNumber: salesInvoices.invoiceNumber,
          invoiceDate: salesInvoices.invoiceDate,
          docType: salesInvoices.docType,
          customerName: salesInvoices.customerNameSnapshot,
          grandTotal: salesInvoices.grandTotal,
        })
        .from(ewayBills)
        .innerJoin(salesInvoices, eq(salesInvoices.id, ewayBills.salesInvoiceId))
        .where(and(eq(ewayBills.organizationId, organizationId), isNull(ewayBills.deletedAt)))
        .orderBy(desc(ewayBills.createdAt));

      const docs = await tx
        .select()
        .from(salesInvoices)
        .where(and(eq(salesInvoices.organizationId, organizationId), isNull(salesInvoices.deletedAt)))
        .orderBy(desc(salesInvoices.invoiceDate))
        .limit(100);

      const eligibleDocs = docs.filter((d) =>
        ['finalized', 'partially_paid', 'paid', 'dispatched'].includes(d.status),
      );

      return { items: bills, eligibleDocs };
    });
  }

  async createEwayBill(
    organizationId: string,
    userId: string,
    input: {
      salesInvoiceId: string;
      ewayBillNumber?: string;
      transporterName?: string;
      transporterId?: string;
      vehicleNumber?: string;
      distanceKm: number;
      transportMode: 'road' | 'rail' | 'air' | 'ship';
      supplyType?: string;
      validUntil?: string;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const [inv] = await tx
        .select()
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.id, input.salesInvoiceId),
            eq(salesInvoices.organizationId, organizationId),
            isNull(salesInvoices.deletedAt),
          ),
        )
        .limit(1);
      if (!inv) throw new NotFoundError('Sales document not found');

      const ewbNo =
        input.ewayBillNumber?.trim() ||
        `EWB${String(Math.floor(1000000000 + Math.random() * 8999999999))}`;
      const validDays = Math.max(1, Math.ceil((input.distanceKm || 100) / 200));
      const d = new Date();
      d.setUTCDate(d.getUTCDate() + validDays);
      const validUntil = input.validUntil || d.toISOString().slice(0, 10);

      const nicPayload = {
        version: '1.0.0421',
        billLists: [
          {
            supplyType: input.supplyType || 'O',
            subSupplyType: inv.docType === 'dispatch_challan' ? '5' : '1',
            docType: inv.docType === 'dispatch_challan' ? 'CHL' : 'INV',
            docNo: inv.invoiceNumber,
            docDate: inv.invoiceDate.split('-').reverse().join('/'),
            fromGstin: org?.gstin || 'URP',
            fromTrdName: org?.name || '',
            fromAddr1: org?.addressLine1 || '',
            fromPlace: org?.city || '',
            fromPincode: Number(org?.pinCode || 100001),
            toGstin: inv.customerGstinSnapshot || 'URP',
            toTrdName: inv.customerNameSnapshot,
            toAddr1: inv.shippingAddressSnapshot || inv.billingAddressSnapshot || '',
            toPlace: inv.placeOfSupply || '',
            transMode: input.transportMode === 'road' ? '1' : input.transportMode === 'rail' ? '2' : input.transportMode === 'air' ? '3' : '4',
            transDistance: input.distanceKm,
            transporterName: input.transporterName || '',
            transporterId: input.transporterId || '',
            vehicleNo: input.vehicleNumber?.toUpperCase() || '',
            totInvValue: Number(inv.grandTotal),
            taxableValue: Number(inv.taxableAmount),
            cgstValue: Number(inv.cgstAmount),
            sgstValue: Number(inv.sgstAmount),
            igstValue: Number(inv.igstAmount),
          },
        ],
      };

      const [created] = await tx
        .insert(ewayBills)
        .values({
          organizationId,
          salesInvoiceId: inv.id,
          ewayBillNumber: ewbNo,
          transporterName: input.transporterName || null,
          transporterId: input.transporterId || null,
          vehicleNumber: input.vehicleNumber?.toUpperCase() || null,
          distanceKm: input.distanceKm,
          transportMode: input.transportMode,
          supplyType: input.supplyType || 'outward',
          validUntil,
          status: 'generated',
          nicPayload,
          createdBy: userId,
        })
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'eway_bill.created',
        entityType: 'eway_bill',
        entityId: created.id,
        metadata: { ewayBillNumber: ewbNo, invoiceNumber: inv.invoiceNumber },
      });

      return created;
    });
  }

  // ---------- GST COMPLIANCE & 2A / 2B ITC MATCH ----------

  async getGstOverview(organizationId: string, month?: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const targetMonth = month || todayIsoDate().slice(0, 7);
      const fromDate = `${targetMonth}-01`;
      const toDate = `${targetMonth}-31`;

      const salesRes = await tx.execute(sql`
        SELECT
          COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS taxable_sales,
          COALESCE(SUM(cgst_amount), 0)::numeric(14,2) AS cgst_out,
          COALESCE(SUM(sgst_amount), 0)::numeric(14,2) AS sgst_out,
          COALESCE(SUM(igst_amount), 0)::numeric(14,2) AS igst_out,
          COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS total_out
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
          COALESCE(SUM(subtotal - discount_amount), 0)::numeric(14,2) AS taxable_purchases,
          COALESCE(SUM(tax_amount), 0)::numeric(14,2) AS total_in
        FROM purchases
        WHERE organization_id = ${organizationId}
          AND deleted_at IS NULL
          AND status IN ('received', 'partially_paid', 'paid')
          AND purchase_date >= ${fromDate}
          AND purchase_date <= ${toDate}
      `);

      const sr = salesRes.rows[0] as Record<string, string>;
      const pr = purRes.rows[0] as Record<string, string>;
      const netPayable = dec(sr.total_out).minus(dec(pr.total_in));

      return {
        filingPeriod: targetMonth,
        outputTax: {
          taxableSales: sr.taxable_sales,
          cgst: sr.cgst_out,
          sgst: sr.sgst_out,
          igst: sr.igst_out,
          totalOutputTax: sr.total_out,
        },
        inputTaxCredit: {
          taxablePurchases: pr.taxable_purchases,
          totalItc: pr.total_in,
        },
        netGstPayable: round2(netPayable),
      };
    });
  }

  async listGstrPortal(organizationId: string, returnType: '2A' | '2B', filingPeriod?: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const period = filingPeriod || todayIsoDate().slice(0, 7);
      const portalRows = await tx
        .select()
        .from(gstPortalRecords)
        .where(
          and(
            eq(gstPortalRecords.organizationId, organizationId),
            eq(gstPortalRecords.returnType, returnType),
            eq(gstPortalRecords.filingPeriod, period),
          ),
        )
        .orderBy(desc(gstPortalRecords.invoiceDate));

      const fromDate = `${period}-01`;
      const toDate = `${period}-31`;
      const booksRows = await tx
        .select()
        .from(purchases)
        .where(
          and(
            eq(purchases.organizationId, organizationId),
            isNull(purchases.deletedAt),
            sql`${purchases.status} IN ('received', 'partially_paid', 'paid')`,
            sql`${purchases.purchaseDate} >= ${fromDate}`,
            sql`${purchases.purchaseDate} <= ${toDate}`,
          ),
        );

      const matchedIds = new Set(
        portalRows.map((p) => p.matchedPurchaseId).filter((id): id is string => Boolean(id)),
      );
      const missingInPortal = booksRows
        .filter((b) => !matchedIds.has(b.id))
        .map((b) => ({
          id: b.id,
          supplierGstin: b.supplierGstinSnapshot || '-',
          supplierName: b.supplierNameSnapshot,
          invoiceNumber: b.supplierInvoiceNumber || b.purchaseNumber,
          invoiceDate: b.purchaseDate,
          totalTax: b.taxAmount,
          invoiceTotal: b.grandTotal,
          matchStatus: 'missing_in_portal' as const,
        }));

      return {
        filingPeriod: period,
        returnType,
        portalRecords: portalRows,
        missingInPortal,
      };
    });
  }

  async importGstrPortal(
    organizationId: string,
    userId: string,
    input: {
      returnType: '2A' | '2B';
      filingPeriod: string;
      records: Array<{
        supplierGstin: string;
        supplierName?: string;
        invoiceNumber: string;
        invoiceDate: string;
        taxableAmount: number;
        cgstAmount?: number;
        sgstAmount?: number;
        igstAmount?: number;
        totalTax?: number;
        invoiceTotal?: number;
      }>;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const booksRows = await tx
        .select()
        .from(purchases)
        .where(
          and(
            eq(purchases.organizationId, organizationId),
            isNull(purchases.deletedAt),
            sql`${purchases.status} IN ('received', 'partially_paid', 'paid')`,
          ),
        );

      const inserted = [];
      for (const rec of input.records) {
        const normGstin = rec.supplierGstin.trim().toUpperCase();
        const normInv = rec.invoiceNumber.trim().toUpperCase();
        const totalTax =
          rec.totalTax !== undefined
            ? rec.totalTax
            : Number(rec.cgstAmount ?? 0) + Number(rec.sgstAmount ?? 0) + Number(rec.igstAmount ?? 0);
        const totalAmt = rec.invoiceTotal !== undefined ? rec.invoiceTotal : rec.taxableAmount + totalTax;

        const bookMatch = booksRows.find(
          (b) =>
            (b.supplierInvoiceNumber?.trim().toUpperCase() === normInv ||
              b.purchaseNumber.trim().toUpperCase() === normInv) &&
            (!b.supplierGstinSnapshot || b.supplierGstinSnapshot.trim().toUpperCase() === normGstin),
        );

        let matchStatus = 'missing_in_books';
        if (bookMatch) {
          const taxDiff = Math.abs(Number(bookMatch.taxAmount) - totalTax);
          const totDiff = Math.abs(Number(bookMatch.grandTotal) - totalAmt);
          matchStatus = taxDiff <= 1 && totDiff <= 1 ? 'matched' : 'mismatch';
        }

        const [row] = await tx
          .insert(gstPortalRecords)
          .values({
            organizationId,
            returnType: input.returnType,
            filingPeriod: input.filingPeriod,
            supplierGstin: normGstin,
            supplierName: rec.supplierName || null,
            invoiceNumber: rec.invoiceNumber.trim(),
            invoiceDate: rec.invoiceDate,
            taxableAmount: round2(rec.taxableAmount),
            cgstAmount: round2(rec.cgstAmount ?? 0),
            sgstAmount: round2(rec.sgstAmount ?? 0),
            igstAmount: round2(rec.igstAmount ?? 0),
            totalTax: round2(totalTax),
            invoiceTotal: round2(totalAmt),
            matchedPurchaseId: bookMatch?.id ?? null,
            matchStatus,
            rawData: rec,
            createdBy: userId,
          })
          .returning();
        inserted.push(row);
      }

      return { importedCount: inserted.length, records: inserted };
    });
  }

  // ---------- PAYMENT FOLLOW-UP RULES ----------

  async listFollowups(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      await this.ensureFollowupRules(tx, organizationId);
      const rules = await tx
        .select()
        .from(paymentFollowupRules)
        .where(eq(paymentFollowupRules.organizationId, organizationId));

      const overdueInvoices = await tx.execute(sql`
        SELECT
          si.id,
          si.invoice_number,
          si.invoice_date::text AS invoice_date,
          si.due_date::text AS due_date,
          si.customer_name_snapshot AS customer_name,
          si.customer_phone_snapshot AS customer_phone,
          c.email AS customer_email,
          si.balance_due::numeric(14,2)::text AS balance_due
        FROM sales_invoices si
        LEFT JOIN customers c ON c.id = si.customer_id
        WHERE si.organization_id = ${organizationId}
          AND si.deleted_at IS NULL
          AND si.status IN ('finalized', 'partially_paid')
          AND si.balance_due > 0
        ORDER BY si.due_date ASC NULLS LAST
        LIMIT 50
      `);

      return { rules, invoices: overdueInvoices.rows };
    });
  }

  async saveFollowupRule(
    organizationId: string,
    input: {
      id?: string;
      name: string;
      triggerType: 'before_due' | 'on_due' | 'after_due';
      daysOffset: number;
      channel: 'email' | 'whatsapp' | 'both';
      subjectTemplate: string;
      messageTemplate: string;
      isActive: boolean;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      if (input.id) {
        const [updated] = await tx
          .update(paymentFollowupRules)
          .set({
            name: input.name,
            triggerType: input.triggerType,
            daysOffset: input.daysOffset,
            channel: input.channel,
            subjectTemplate: input.subjectTemplate,
            messageTemplate: input.messageTemplate,
            isActive: input.isActive,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(paymentFollowupRules.id, input.id),
              eq(paymentFollowupRules.organizationId, organizationId),
            ),
          )
          .returning();
        if (!updated) throw new NotFoundError('Follow-up rule not found');
        return updated;
      }

      const [created] = await tx
        .insert(paymentFollowupRules)
        .values({
          organizationId,
          name: input.name,
          triggerType: input.triggerType,
          daysOffset: input.daysOffset,
          channel: input.channel,
          subjectTemplate: input.subjectTemplate,
          messageTemplate: input.messageTemplate,
          isActive: input.isActive,
        })
        .returning();
      return created;
    });
  }
}
