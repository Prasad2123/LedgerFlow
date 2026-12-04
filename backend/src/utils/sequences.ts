import { sql } from 'drizzle-orm';
import { invoiceNumberSequences } from '../database/schema.js';
import type { AppDb } from '../providers/interfaces.js';

/**
 * Generates a gap-free, concurrency-safe sequential document number
 * (e.g., INV/2026-27/0001) using row-level locking on invoice_number_sequences.
 */
export async function nextSequentialNumber(
  tx: AppDb,
  params: {
    organizationId: string;
    sequenceType:
      | 'sales_invoice'
      | 'purchase'
      | 'payment'
      | 'transfer'
      | 'stock_count'
      | 'quotation'
      | 'sales_order'
      | 'sales_return'
      | 'credit_note'
      | 'purchase_order'
      | 'goods_receipt'
      | 'purchase_return'
      | 'debit_note'
      | 'expense'
      | 'employee'
      | 'pos_bill'
      | 'proforma'
      | 'dispatch_challan'
      | 'export_tax'
      | 'export_proforma'
      | 'sales_adjustment'
      | 'job_work'
      | 'tds'
      | 'journal'
      | 'eway_bill';
    financialYear: string;
    prefix: string;
    fyReset?: boolean;
  },
): Promise<string> {
  const effectiveFy = params.fyReset === false ? 'ALL' : params.financialYear;
  await tx
    .insert(invoiceNumberSequences)
    .values({
      organizationId: params.organizationId,
      sequenceType: params.sequenceType,
      financialYear: effectiveFy,
      prefix: params.prefix,
      lastNumber: 0,
    })
    .onConflictDoNothing();

  const locked = await tx.execute(sql`
    SELECT id, last_number
    FROM invoice_number_sequences
    WHERE organization_id = ${params.organizationId}
      AND sequence_type = ${params.sequenceType}
      AND financial_year = ${effectiveFy}
      AND prefix = ${params.prefix}
    FOR UPDATE
  `);

  const row = locked.rows[0] as { id: string; last_number: number };
  const nextNum = Number(row.last_number) + 1;

  await tx.execute(sql`
    UPDATE invoice_number_sequences
    SET last_number = ${nextNum}, updated_at = NOW()
    WHERE id = ${row.id}
  `);

  const padded = String(nextNum).padStart(4, '0');
  if (params.sequenceType === 'employee' || params.fyReset === false) {
    return `${params.prefix}-${padded}`;
  }
  return `${params.prefix}/${params.financialYear}/${padded}`;
}
