import crypto from 'node:crypto';
import { and, desc, eq, isNull, lte } from 'drizzle-orm';
import {
  customers,
  jobWorkOrders,
  organizations,
  recurringSchedules,
  salesInvoiceItems,
  salesInvoices,
  suppliers,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { getFinancialYear, todayIsoDate } from '../../utils/money.js';
import { assertNotPeriodLocked } from '../../utils/periodLock.js';
import { nextSequentialNumber } from '../../utils/sequences.js';
import { SalesService } from '../sales/sales.service.js';

function addFrequencyInterval(isoDate: string, frequency: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (frequency === 'weekly') d.setUTCDate(d.getUTCDate() + 7);
  else if (frequency === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1);
  else if (frequency === 'quarterly') d.setUTCMonth(d.getUTCMonth() + 3);
  else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export class SalesExtensionsService {
  private readonly salesService: SalesService;

  constructor(private readonly dbProvider: DatabaseProvider) {
    this.salesService = new SalesService(dbProvider);
  }

  // ---------- AUTO-BILLING (RECURRING SCHEDULES) ----------

  async listRecurring(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      return tx
        .select({
          schedule: recurringSchedules,
          customerName: customers.name,
        })
        .from(recurringSchedules)
        .leftJoin(customers, eq(customers.id, recurringSchedules.customerId))
        .where(
          and(
            eq(recurringSchedules.organizationId, organizationId),
            isNull(recurringSchedules.deletedAt),
          ),
        )
        .orderBy(desc(recurringSchedules.createdAt));
    });
  }

  async createRecurring(
    organizationId: string,
    userId: string,
    input: {
      scheduleName: string;
      customerId?: string | null;
      frequency: 'weekly' | 'monthly' | 'quarterly' | 'yearly';
      startDate: string;
      endDate?: string | null;
      autoFinalize?: boolean;
      templatePayload: Record<string, unknown>;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [created] = await tx
        .insert(recurringSchedules)
        .values({
          organizationId,
          scheduleName: input.scheduleName,
          customerId: input.customerId ?? null,
          frequency: input.frequency,
          startDate: input.startDate,
          nextRunDate: input.startDate,
          endDate: input.endDate ?? null,
          autoFinalize: Boolean(input.autoFinalize),
          templatePayload: input.templatePayload,
          createdBy: userId,
        })
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'recurring.created',
        entityType: 'recurring_schedule',
        entityId: created.id,
        metadata: { scheduleName: created.scheduleName, frequency: created.frequency },
      });

      return created;
    });
  }

  async updateRecurringStatus(
    organizationId: string,
    scheduleId: string,
    status: 'active' | 'paused' | 'completed',
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [updated] = await tx
        .update(recurringSchedules)
        .set({ status, updatedAt: new Date() })
        .where(
          and(
            eq(recurringSchedules.id, scheduleId),
            eq(recurringSchedules.organizationId, organizationId),
          ),
        )
        .returning();
      if (!updated) throw new NotFoundError('Recurring schedule not found');
      return updated;
    });
  }

  async runRecurringSchedule(organizationId: string, userId: string, scheduleId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [sched] = await tx
        .select()
        .from(recurringSchedules)
        .where(
          and(
            eq(recurringSchedules.id, scheduleId),
            eq(recurringSchedules.organizationId, organizationId),
            isNull(recurringSchedules.deletedAt),
          ),
        )
        .limit(1);
      if (!sched) throw new NotFoundError('Recurring schedule not found');
      if (sched.status === 'completed') {
        throw new ConflictError('Schedule has already completed');
      }

      const payload = (sched.templatePayload || {}) as {
        items?: Array<{
          productId: string;
          quantity: number;
          unitPrice?: number;
          taxRate?: number;
        }>;
        notes?: string;
        warehouseId?: string;
        paymentTerms?: string;
      };
      if (!payload.items || payload.items.length === 0) {
        throw new BadRequestError('Recurring template requires at least one product line');
      }

      const invoiceRes = await this.salesService.createInvoiceInTx(tx, organizationId, userId, {
        customerId: sched.customerId,
        warehouseId: payload.warehouseId,
        invoiceDate: todayIsoDate(),
        paymentTerms: payload.paymentTerms,
        notes: payload.notes || `Auto-billed from ${sched.scheduleName}`,
        items: payload.items,
        finalizeImmediately: sched.autoFinalize,
      });

      const nextDate = addFrequencyInterval(sched.nextRunDate, sched.frequency);
      const nextStatus =
        sched.endDate && nextDate > String(sched.endDate) ? 'completed' : sched.status;

      const [updatedSched] = await tx
        .update(recurringSchedules)
        .set({
          lastRunAt: new Date(),
          nextRunDate: nextDate,
          runCount: Number(sched.runCount) + 1,
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(recurringSchedules.id, sched.id))
        .returning();

      return { schedule: updatedSched, invoice: invoiceRes.invoice };
    });
  }

  async processDueSchedules(organizationId: string, userId: string) {
    const today = todayIsoDate();
    const dueIds = await this.dbProvider.withTenant(organizationId, async (tx) => {
      const rows = await tx
        .select({ id: recurringSchedules.id })
        .from(recurringSchedules)
        .where(
          and(
            eq(recurringSchedules.organizationId, organizationId),
            eq(recurringSchedules.status, 'active'),
            lte(recurringSchedules.nextRunDate, today),
            isNull(recurringSchedules.deletedAt),
          ),
        );
      return rows.map((r) => r.id);
    });

    const generated = [];
    for (const id of dueIds) {
      generated.push(await this.runRecurringSchedule(organizationId, userId, id));
    }
    return { processedCount: generated.length, generated };
  }

  // ---------- JOB WORK ORDERS ----------

  async listJobWork(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      return tx
        .select()
        .from(jobWorkOrders)
        .where(and(eq(jobWorkOrders.organizationId, organizationId), isNull(jobWorkOrders.deletedAt)))
        .orderBy(desc(jobWorkOrders.issueDate), desc(jobWorkOrders.createdAt));
    });
  }

  async createJobWork(
    organizationId: string,
    userId: string,
    input: {
      direction: 'outward' | 'inward';
      partyType: 'customer' | 'supplier';
      customerId?: string | null;
      supplierId?: string | null;
      warehouseId?: string | null;
      challanRef?: string;
      issueDate?: string;
      expectedReturnDate?: string;
      processType?: string;
      notes?: string;
      items: Array<{
        productId?: string;
        itemName: string;
        quantity: number;
        unitCost?: number;
        remarks?: string;
      }>;
    },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const issueDate = input.issueDate || todayIsoDate();
      await assertNotPeriodLocked(tx, organizationId, issueDate);

      let partyName = 'External Job Worker';
      if (input.partyType === 'customer' && input.customerId) {
        const [c] = await tx
          .select({ name: customers.name })
          .from(customers)
          .where(and(eq(customers.id, input.customerId), eq(customers.organizationId, organizationId)))
          .limit(1);
        if (!c) throw new NotFoundError('Customer not found');
        partyName = c.name;
      } else if (input.supplierId) {
        const [s] = await tx
          .select({ name: suppliers.name })
          .from(suppliers)
          .where(and(eq(suppliers.id, input.supplierId), eq(suppliers.organizationId, organizationId)))
          .limit(1);
        if (!s) throw new NotFoundError('Supplier not found');
        partyName = s.name;
      }

      const [org] = await tx
        .select({ fyStart: organizations.financialYearStartMonth })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const fy = getFinancialYear(issueDate, org?.fyStart ?? 4);
      const jobNumber = await nextSequentialNumber(tx, {
        organizationId,
        sequenceType: 'job_work',
        financialYear: fy,
        prefix: 'JW',
      });

      const totalValue = input.items
        .reduce((acc, it) => acc + Number(it.quantity) * Number(it.unitCost ?? 0), 0)
        .toFixed(2);

      const [created] = await tx
        .insert(jobWorkOrders)
        .values({
          organizationId,
          jobNumber,
          direction: input.direction,
          partyType: input.partyType,
          customerId: input.customerId ?? null,
          supplierId: input.supplierId ?? null,
          partyNameSnapshot: partyName,
          warehouseId: input.warehouseId ?? null,
          challanRef: input.challanRef || null,
          issueDate,
          expectedReturnDate: input.expectedReturnDate || null,
          processType: input.processType || null,
          status: 'open',
          items: input.items,
          totalValue,
          notes: input.notes || null,
          createdBy: userId,
        })
        .returning();

      return created;
    });
  }

  async updateJobWorkStatus(
    organizationId: string,
    id: string,
    status: 'open' | 'in_process' | 'completed' | 'cancelled',
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [updated] = await tx
        .update(jobWorkOrders)
        .set({
          status,
          completionDate: status === 'completed' ? todayIsoDate() : null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(jobWorkOrders.id, id),
            eq(jobWorkOrders.organizationId, organizationId),
            isNull(jobWorkOrders.deletedAt),
          ),
        )
        .returning();
      if (!updated) throw new NotFoundError('Job work order not found');
      return updated;
    });
  }

  // ---------- E-INVOICE HUB ----------

  async listEInvoices(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [org] = await tx
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      const invoices = await tx
        .select()
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.organizationId, organizationId),
            isNull(salesInvoices.deletedAt),
          ),
        )
        .orderBy(desc(salesInvoices.invoiceDate), desc(salesInvoices.createdAt))
        .limit(150);

      const eligible = invoices.filter(
        (inv) =>
          ['tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment'].includes(inv.docType) &&
          ['finalized', 'partially_paid', 'paid'].includes(inv.status),
      );

      const enriched = await Promise.all(
        eligible.map(async (inv) => {
          const items = await tx
            .select()
            .from(salesInvoiceItems)
            .where(eq(salesInvoiceItems.invoiceId, inv.id));
          const errors: string[] = [];
          if (!org?.gstin) errors.push('Business GSTIN missing in Settings');
          if (!org?.state) errors.push('Supplier State missing in Business Profile');
          if (inv.docType !== 'export_tax' && !inv.customerGstinSnapshot) {
            errors.push('Buyer GSTIN missing for B2B e-Invoice');
          }
          if (!inv.placeOfSupply) errors.push('Place of Supply state missing');
          if (items.some((it) => !it.hsnSacSnapshot)) {
            errors.push('One or more line items are missing HSN/SAC code');
          }
          return {
            ...inv,
            itemCount: items.length,
            validationErrors: errors,
            isEligibleValid: errors.length === 0,
          };
        }),
      );

      return { items: enriched };
    });
  }

  async getNicEInvoiceJson(organizationId: string, invoiceId: string) {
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
            eq(salesInvoices.id, invoiceId),
            eq(salesInvoices.organizationId, organizationId),
            isNull(salesInvoices.deletedAt),
          ),
        )
        .limit(1);
      if (!inv) throw new NotFoundError('Invoice not found');

      const items = await tx
        .select()
        .from(salesInvoiceItems)
        .where(eq(salesInvoiceItems.invoiceId, inv.id));

      return {
        Version: '1.1',
        TranDtls: {
          TaxSch: 'GST',
          SupTyp: inv.docType === 'export_tax' ? 'EXPWP' : 'B2B',
          RegRev: 'N',
          IgstOnIntra: 'N',
        },
        DocDtls: {
          Typ: inv.docType === 'sales_adjustment' ? 'DBN' : 'INV',
          No: inv.invoiceNumber,
          Dt: inv.invoiceDate.split('-').reverse().join('/'),
        },
        SellerDtls: {
          Gstin: org?.gstin || '',
          LglNm: org?.name || '',
          Addr1: org?.addressLine1 || '',
          Loc: org?.city || '',
          Pin: Number(org?.pinCode || 0) || 100001,
          Stcd: org?.gstin ? org.gstin.slice(0, 2) : '29',
        },
        BuyerDtls: {
          Gstin: inv.customerGstinSnapshot || (inv.docType === 'export_tax' ? 'URP' : ''),
          LglNm: inv.customerNameSnapshot,
          Pos: inv.customerGstinSnapshot ? inv.customerGstinSnapshot.slice(0, 2) : '29',
          Addr1: inv.billingAddressSnapshot || inv.placeOfSupply || '',
          Loc: inv.customerStateSnapshot || inv.placeOfSupply || '',
          Stcd: inv.customerGstinSnapshot ? inv.customerGstinSnapshot.slice(0, 2) : '29',
        },
        ItemList: items.map((it, idx) => ({
          SlNo: String(idx + 1),
          PrdDesc: it.productNameSnapshot,
          IsServc: 'N',
          HsnCd: it.hsnSacSnapshot || '9999',
          Qty: Number(it.quantity),
          Unit: it.unitNameSnapshot.toUpperCase(),
          UnitPrice: Number(it.unitPrice),
          TotAmt: Number(it.taxableAmount) + Number(it.discountAmount),
          Discount: Number(it.discountAmount),
          AssAmt: Number(it.taxableAmount),
          GstRt: Number(it.taxRate),
          IgstAmt: Number(it.igstAmount),
          CgstAmt: Number(it.cgstAmount),
          SgstAmt: Number(it.sgstAmount),
          TotItemVal: Number(it.lineTotal),
        })),
        ValDtls: {
          AssVal: Number(inv.taxableAmount),
          CgstVal: Number(inv.cgstAmount),
          SgstVal: Number(inv.sgstAmount),
          IgstVal: Number(inv.igstAmount),
          Discount: Number(inv.discountAmount),
          TotInvVal: Number(inv.grandTotal),
        },
      };
    });
  }

  async recordIrn(
    organizationId: string,
    userId: string,
    invoiceId: string,
    input: { irn?: string; ackNumber?: string; signedQr?: string },
  ) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [inv] = await tx
        .select()
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.id, invoiceId),
            eq(salesInvoices.organizationId, organizationId),
            isNull(salesInvoices.deletedAt),
          ),
        )
        .limit(1);
      if (!inv) throw new NotFoundError('Invoice not found');

      const irnHash =
        input.irn?.trim() ||
        crypto
          .createHash('sha256')
          .update(`${organizationId}:${inv.invoiceNumber}:${inv.invoiceDate}`)
          .digest('hex');
      const ackNo = input.ackNumber?.trim() || String(Math.floor(100000000000 + Math.random() * 899999999999));
      const signedQr =
        input.signedQr?.trim() ||
        `NIC-EINV|${inv.invoiceNumber}|IRN:${irnHash.slice(0, 16)}|TOTAL:${inv.grandTotal}`;

      const [updated] = await tx
        .update(salesInvoices)
        .set({
          irn: irnHash,
          ackNumber: ackNo,
          ackDate: new Date(),
          signedQr,
          eInvoiceStatus: 'generated',
          updatedAt: new Date(),
        })
        .where(eq(salesInvoices.id, inv.id))
        .returning();

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: 'einvoice.irn_recorded',
        entityType: 'sales_invoice',
        entityId: inv.id,
        metadata: { invoiceNumber: inv.invoiceNumber, irn: irnHash },
      });

      return updated;
    });
  }
}
