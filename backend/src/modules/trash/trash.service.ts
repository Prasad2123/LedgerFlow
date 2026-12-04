import { sql } from 'drizzle-orm';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { writeAuditLog } from '../../utils/audit.js';
import { BadRequestError, NotFoundError } from '../../utils/errors.js';
import { assertNotPeriodLocked } from '../../utils/periodLock.js';

export type SoftDeletableEntity =
  | 'sales_invoice'
  | 'purchase'
  | 'expense'
  | 'payment'
  | 'quotation'
  | 'sales_order'
  | 'purchase_order'
  | 'job_work_order'
  | 'journal_voucher';

interface EntityMeta {
  table: string;
  label: string;
  numCol: string;
  partyCol: string;
  dateCol: string;
  amountCol: string;
}

const ENTITY_MAP: Record<SoftDeletableEntity, EntityMeta> = {
  sales_invoice: {
    table: 'sales_invoices',
    label: 'Sales Document',
    numCol: 'invoice_number',
    partyCol: 'customer_name_snapshot',
    dateCol: 'invoice_date',
    amountCol: 'grand_total',
  },
  purchase: {
    table: 'purchases',
    label: 'Purchase Bill',
    numCol: 'purchase_number',
    partyCol: 'supplier_name_snapshot',
    dateCol: 'purchase_date',
    amountCol: 'grand_total',
  },
  expense: {
    table: 'expenses',
    label: 'Expense',
    numCol: 'expense_number',
    partyCol: 'vendor_payee',
    dateCol: 'expense_date',
    amountCol: 'amount',
  },
  payment: {
    table: 'payments',
    label: 'Payment',
    numCol: 'payment_number',
    partyCol: 'party_type',
    dateCol: 'payment_date',
    amountCol: 'amount',
  },
  quotation: {
    table: 'quotations',
    label: 'Quotation',
    numCol: 'quotation_number',
    partyCol: 'customer_name_snapshot',
    dateCol: 'quotation_date',
    amountCol: 'grand_total',
  },
  sales_order: {
    table: 'sales_orders',
    label: 'Sales Order',
    numCol: 'order_number',
    partyCol: 'customer_name_snapshot',
    dateCol: 'order_date',
    amountCol: 'grand_total',
  },
  purchase_order: {
    table: 'purchase_orders',
    label: 'Purchase Order',
    numCol: 'po_number',
    partyCol: 'supplier_name_snapshot',
    dateCol: 'order_date',
    amountCol: 'grand_total',
  },
  job_work_order: {
    table: 'job_work_orders',
    label: 'Job Work Order',
    numCol: 'job_number',
    partyCol: 'party_name_snapshot',
    dateCol: 'issue_date',
    amountCol: 'total_value',
  },
  journal_voucher: {
    table: 'journal_vouchers',
    label: 'Journal Voucher',
    numCol: 'voucher_number',
    partyCol: 'narration',
    dateCol: 'voucher_date',
    amountCol: 'total_debit',
  },
};

export class TrashService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  async listTrash(organizationId: string, entityType?: SoftDeletableEntity) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const types = entityType
        ? [entityType]
        : (Object.keys(ENTITY_MAP) as SoftDeletableEntity[]);

      const items: Array<{
        entityType: SoftDeletableEntity;
        entityLabel: string;
        id: string;
        documentNumber: string;
        partyOrDescription: string;
        documentDate: string;
        amount: string;
        status: string;
        deletedAt: string;
      }> = [];

      for (const t of types) {
        const meta = ENTITY_MAP[t];
        const statusExpr = t === 'payment' ? 'direction' : 'status';
        const res = await tx.execute(sql`
          SELECT
            id,
            ${sql.raw(meta.numCol)}::text AS doc_num,
            COALESCE(${sql.raw(meta.partyCol)}::text, '-') AS party,
            ${sql.raw(meta.dateCol)}::text AS doc_date,
            COALESCE(${sql.raw(meta.amountCol)}, 0)::numeric(14,2)::text AS amount,
            COALESCE(${sql.raw(statusExpr)}::text, 'deleted') AS status,
            deleted_at::text AS deleted_at
          FROM ${sql.raw(meta.table)}
          WHERE organization_id = ${organizationId}
            AND deleted_at IS NOT NULL
          ORDER BY deleted_at DESC
          LIMIT 100
        `);
        for (const r of res.rows) {
          items.push({
            entityType: t,
            entityLabel: meta.label,
            id: String(r.id),
            documentNumber: String(r.doc_num),
            partyOrDescription: String(r.party),
            documentDate: String(r.doc_date),
            amount: String(r.amount),
            status: String(r.status),
            deletedAt: String(r.deleted_at),
          });
        }
      }

      items.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
      return { items };
    });
  }

  async softDelete(
    organizationId: string,
    userId: string,
    entityType: SoftDeletableEntity,
    entityId: string,
  ) {
    const meta = ENTITY_MAP[entityType];
    if (!meta) throw new BadRequestError('Unsupported entity type for deletion');

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const found = await tx.execute(sql`
        SELECT id, ${sql.raw(meta.numCol)}::text AS doc_num, ${sql.raw(meta.dateCol)}::text AS doc_date, deleted_at
        FROM ${sql.raw(meta.table)}
        WHERE id = ${entityId}
          AND organization_id = ${organizationId}
        LIMIT 1
      `);
      const row = found.rows[0] as
        | { id: string; doc_num: string; doc_date: string; deleted_at: string | null }
        | undefined;
      if (!row) throw new NotFoundError(`${meta.label} not found`);
      if (row.deleted_at) throw new BadRequestError(`${meta.label} is already in Trash`);

      await assertNotPeriodLocked(tx, organizationId, row.doc_date);

      await tx.execute(sql`
        UPDATE ${sql.raw(meta.table)}
        SET deleted_at = NOW()
        WHERE id = ${entityId}
          AND organization_id = ${organizationId}
      `);

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: `${entityType}.soft_deleted`,
        entityType,
        entityId,
        metadata: { documentNumber: row.doc_num },
      });

      return { entityType, entityId, deleted: true };
    });
  }

  async restore(
    organizationId: string,
    userId: string,
    entityType: SoftDeletableEntity,
    entityId: string,
  ) {
    const meta = ENTITY_MAP[entityType];
    if (!meta) throw new BadRequestError('Unsupported entity type for restore');

    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const found = await tx.execute(sql`
        SELECT id, ${sql.raw(meta.numCol)}::text AS doc_num, ${sql.raw(meta.dateCol)}::text AS doc_date, deleted_at
        FROM ${sql.raw(meta.table)}
        WHERE id = ${entityId}
          AND organization_id = ${organizationId}
        LIMIT 1
      `);
      const row = found.rows[0] as
        | { id: string; doc_num: string; doc_date: string; deleted_at: string | null }
        | undefined;
      if (!row) throw new NotFoundError(`${meta.label} not found`);
      if (!row.deleted_at) throw new BadRequestError(`${meta.label} is not deleted`);

      await assertNotPeriodLocked(tx, organizationId, row.doc_date);

      await tx.execute(sql`
        UPDATE ${sql.raw(meta.table)}
        SET deleted_at = NULL
        WHERE id = ${entityId}
          AND organization_id = ${organizationId}
      `);

      await writeAuditLog(tx, {
        organizationId,
        userId,
        action: `${entityType}.restored`,
        entityType,
        entityId,
        metadata: { documentNumber: row.doc_num },
      });

      return { entityType, entityId, restored: true };
    });
  }
}
