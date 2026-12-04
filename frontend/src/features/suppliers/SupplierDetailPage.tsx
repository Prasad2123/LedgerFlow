import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Download } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatusBadge } from '../../components/ui/Card';
import { useAuth } from '../../providers/AuthProvider';
import { apiClient } from '../../services/apiClient';
import type { PaymentRecord, Purchase, Supplier } from '../../types/api';
import { formatCurrency, formatDate } from '../../utils/format';

interface LedgerRow {
  date: string;
  type: string;
  reference: string;
  credit: number;
  debit: number;
  balance: string;
  notes: string | null;
}

interface DebitNoteRow {
  id: string;
  debitNoteNumber: string;
  issueDate: string;
  totalAmount: string;
  remainingAmount: string;
  status: string;
}

export function SupplierDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { activeOrg } = useAuth();
  const currency = activeOrg?.currency || 'INR';
  const [tab, setTab] = useState<'ledger' | 'purchases' | 'debits'>('ledger');

  const detailQ = useQuery({
    queryKey: ['supplier-detail', id],
    queryFn: () =>
      apiClient.get<{
        supplier: Supplier;
        purchases: Purchase[];
        payments: PaymentRecord[];
        debitNotes?: DebitNoteRow[];
        openDebitBalance?: string;
        outstandingAmount: string;
        ledger?: LedgerRow[];
      }>(`/suppliers/${id}`),
    enabled: Boolean(id),
  });

  const d = detailQ.data;

  const exportLedgerCsv = () => {
    if (!d?.ledger?.length) return;
    const rows = [
      ['Date', 'Type', 'Reference', 'Credit (Purchased)', 'Debit (Paid/Return)', 'Running Balance', 'Notes'].join(','),
      ...d.ledger.map((l) =>
        [l.date, l.type, l.reference, l.credit, l.debit, l.balance, `"${(l.notes || '').replace(/"/g, '""')}"`].join(','),
      ),
    ].join('\n');
    const blob = new Blob([rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${d.supplier.name.replace(/[^a-z0-9]+/gi, '-')}-ledger.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <Link to="/contacts/suppliers" className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Suppliers
      </Link>

      <PageHeader
        title={d?.supplier.name || 'Supplier Details'}
        subtitle={
          d?.supplier
            ? `${d.supplier.contactPerson || d.supplier.phone || 'Supplier'} • Terms: ${d.supplier.paymentTerms || 'Due on Receipt'}`
            : undefined
        }
        actions={
          d?.ledger?.length ? (
            <Button variant="secondary" onClick={exportLedgerCsv}>
              <Download className="h-4 w-4" />
              Export Ledger CSV
            </Button>
          ) : undefined
        }
      />

      {d && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Card className="p-4">
              <p className="text-xs text-ink-secondary">Outstanding Payable</p>
              <p className="text-xl font-semibold text-status-warningText mt-1">
                {formatCurrency(d.outstandingAmount, currency)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-ink-secondary">Open Debit Notes</p>
              <p className="text-xl font-semibold text-status-successText mt-1">
                {formatCurrency(d.openDebitBalance ?? '0', currency)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-ink-secondary">State &amp; GSTIN</p>
              <p className="text-sm font-medium text-ink mt-1">{d.supplier.state || '—'}</p>
              <p className="text-xs text-ink-secondary">{d.supplier.gstin || 'Unregistered'}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-ink-secondary">Address</p>
              <p className="text-xs text-ink mt-1">{d.supplier.address || '—'}</p>
            </Card>
          </div>

          <div className="flex gap-2 border-b border-line pb-2">
            {[
              { key: 'ledger', label: `Account Ledger (${d.ledger?.length ?? 0})` },
              { key: 'purchases', label: `Purchases & Payments (${d.purchases.length})` },
              { key: 'debits', label: `Debit Notes (${d.debitNotes?.length ?? 0})` },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key as typeof tab)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium border ${
                  tab === t.key
                    ? 'bg-brand text-brand-on border-brand'
                    : 'bg-surface text-ink-secondary border-line hover:text-ink'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'ledger' && (
            <Card className="p-4">
              <h2 className="text-sm font-semibold text-ink mb-3">Chronological Supplier Ledger</h2>
              {!(d.ledger ?? []).length ? (
                <p className="text-xs text-ink-secondary py-6 text-center">No ledger transactions yet</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-line text-ink-secondary uppercase">
                      <tr>
                        <th className="py-2 pr-3">Date</th>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3">Reference</th>
                        <th className="py-2 px-3 text-right">Payable (+)</th>
                        <th className="py-2 px-3 text-right">Paid/Return (-)</th>
                        <th className="py-2 pl-3 text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {d.ledger?.map((row, i) => (
                        <tr key={`${row.reference}-${i}`}>
                          <td className="py-2 pr-3 text-ink-secondary">{formatDate(row.date)}</td>
                          <td className="py-2 px-3">
                            <StatusBadge status={row.type} />
                          </td>
                          <td className="py-2 px-3 font-medium text-ink">
                            {row.reference}
                            {row.notes && (
                              <span className="block text-[11px] text-ink-muted font-normal">
                                {row.notes}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {row.credit > 0 ? formatCurrency(row.credit, currency) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right text-status-successText">
                            {row.debit > 0 ? formatCurrency(row.debit, currency) : '—'}
                          </td>
                          <td className="py-2 pl-3 text-right font-semibold text-ink">
                            {formatCurrency(row.balance, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'purchases' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card className="p-4">
                <h2 className="text-sm font-semibold text-ink mb-3">Purchase History</h2>
                {d.purchases.length ? (
                  <div className="divide-y divide-line">
                    {d.purchases.map((pur) => (
                      <Link
                        key={pur.id}
                        to={`/purchases/${pur.id}`}
                        className="py-2.5 flex items-center justify-between hover:bg-surface-subtle/60 px-2 -mx-2 rounded"
                      >
                        <div>
                          <p className="text-sm font-medium text-brand">{pur.purchaseNumber}</p>
                          <p className="text-xs text-ink-secondary">{formatDate(pur.purchaseDate)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-medium">{formatCurrency(pur.grandTotal, currency)}</p>
                          <StatusBadge status={pur.status} />
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-ink-secondary py-6 text-center">No purchases yet</p>
                )}
              </Card>

              <Card className="p-4">
                <h2 className="text-sm font-semibold text-ink mb-3">Payment History</h2>
                {d.payments.length ? (
                  <div className="divide-y divide-line">
                    {d.payments.map((pay) => (
                      <div key={pay.id} className="py-2.5 flex items-center justify-between">
                        <div>
                          <p className="text-sm font-medium text-ink">{pay.paymentNumber}</p>
                          <p className="text-xs text-ink-secondary uppercase">
                            {formatDate(pay.paymentDate)} • {pay.paymentMethod.replace(/_/g, ' ')}
                          </p>
                        </div>
                        <p className="text-sm font-semibold text-ink">
                          {formatCurrency(pay.amount, currency)}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-ink-secondary py-6 text-center">No payments yet</p>
                )}
              </Card>
            </div>
          )}

          {tab === 'debits' && (
            <Card className="p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-ink">Debit Notes</h2>
                <Link to="/purchases/returns" className="text-xs text-brand hover:underline font-medium">
                  Manage Purchase Returns &amp; Debit Notes
                </Link>
              </div>
              {!(d.debitNotes ?? []).length ? (
                <p className="text-xs text-ink-secondary py-6 text-center">No debit notes issued</p>
              ) : (
                <div className="divide-y divide-line">
                  {d.debitNotes?.map((dn) => (
                    <div key={dn.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-medium text-ink">{dn.debitNoteNumber}</p>
                        <p className="text-ink-secondary">{formatDate(dn.issueDate)}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-ink">
                          Remaining: {formatCurrency(dn.remainingAmount, currency)} /{' '}
                          {formatCurrency(dn.totalAmount, currency)}
                        </p>
                        <StatusBadge status={dn.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
