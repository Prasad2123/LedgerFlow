import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Download } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatusBadge } from '../../components/ui/Card';
import { useAuth } from '../../providers/AuthProvider';
import { apiClient } from '../../services/apiClient';
import type { Customer, PaymentRecord, SalesInvoice } from '../../types/api';
import { formatCurrency, formatDate } from '../../utils/format';

interface LedgerRow {
  date: string;
  type: string;
  reference: string;
  debit: number;
  credit: number;
  balance: string;
  notes: string | null;
}

interface CreditNoteRow {
  id: string;
  creditNoteNumber: string;
  issueDate: string;
  totalAmount: string;
  remainingAmount: string;
  status: string;
}

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { activeOrg } = useAuth();
  const currency = activeOrg?.currency || 'INR';
  const [tab, setTab] = useState<'ledger' | 'invoices' | 'credits'>('ledger');

  const detailQ = useQuery({
    queryKey: ['customer-detail', id],
    queryFn: () =>
      apiClient.get<{
        customer: Customer;
        invoices: SalesInvoice[];
        payments: PaymentRecord[];
        creditNotes?: CreditNoteRow[];
        openCreditBalance?: string;
        outstandingAmount: string;
        ledger?: LedgerRow[];
      }>(`/customers/${id}`),
    enabled: Boolean(id),
  });

  const d = detailQ.data;

  const exportLedgerCsv = () => {
    if (!d?.ledger?.length) return;
    const rows = [
      ['Date', 'Type', 'Reference', 'Debit (Invoiced)', 'Credit (Paid/Return)', 'Running Balance', 'Notes'].join(','),
      ...d.ledger.map((l) =>
        [l.date, l.type, l.reference, l.debit, l.credit, l.balance, `"${(l.notes || '').replace(/"/g, '""')}"`].join(','),
      ),
    ].join('\n');
    const blob = new Blob([rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${d.customer.name.replace(/[^a-z0-9]+/gi, '-')}-ledger.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <Link to="/contacts/customers" className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Customers
      </Link>

      <PageHeader
        title={d?.customer.name || 'Customer Details'}
        subtitle={
          d?.customer
            ? `${d.customer.phone || d.customer.email || 'No contact'} • Terms: ${d.customer.paymentTerms || 'Due on Receipt'}`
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
              <p className="text-xs text-ink-secondary">Outstanding Receivable</p>
              <p className="text-xl font-semibold text-status-warningText mt-1">
                {formatCurrency(d.outstandingAmount, currency)}
              </p>
              {Number(d.customer.creditLimit ?? 0) > 0 && (
                <p className="text-xs text-ink-muted mt-1">
                  Credit Limit: {formatCurrency(d.customer.creditLimit!, currency)}
                </p>
              )}
            </Card>
            <Card className="p-4">
              <p className="text-xs text-ink-secondary">Open Credit Notes</p>
              <p className="text-xl font-semibold text-status-successText mt-1">
                {formatCurrency(d.openCreditBalance ?? '0', currency)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-ink-secondary">State &amp; GSTIN</p>
              <p className="text-sm font-medium text-ink mt-1">{d.customer.state || '—'}</p>
              <p className="text-xs text-ink-secondary">{d.customer.gstin || 'Unregistered'}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-ink-secondary">Billing Address</p>
              <p className="text-xs text-ink mt-1">{d.customer.billingAddress || '—'}</p>
            </Card>
          </div>

          <div className="flex gap-2 border-b border-line pb-2">
            {[
              { key: 'ledger', label: `Account Ledger (${d.ledger?.length ?? 0})` },
              { key: 'invoices', label: `Invoices & Payments (${d.invoices.length})` },
              { key: 'credits', label: `Credit Notes (${d.creditNotes?.length ?? 0})` },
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
              <h2 className="text-sm font-semibold text-ink mb-3">Chronological Customer Ledger</h2>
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
                        <th className="py-2 px-3 text-right">Debit (+)</th>
                        <th className="py-2 px-3 text-right">Credit (-)</th>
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
                            {row.debit > 0 ? formatCurrency(row.debit, currency) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right text-status-successText">
                            {row.credit > 0 ? formatCurrency(row.credit, currency) : '—'}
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

          {tab === 'invoices' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card className="p-4">
                <h2 className="text-sm font-semibold text-ink mb-3">Sales Invoices</h2>
                {d.invoices.length ? (
                  <div className="divide-y divide-line">
                    {d.invoices.map((inv) => (
                      <Link
                        key={inv.id}
                        to={`/sales/invoices/${inv.id}`}
                        className="py-2.5 flex items-center justify-between hover:bg-surface-subtle/60 px-2 -mx-2 rounded"
                      >
                        <div>
                          <p className="text-sm font-medium text-brand">{inv.invoiceNumber}</p>
                          <p className="text-xs text-ink-secondary">{formatDate(inv.invoiceDate)}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-medium">{formatCurrency(inv.grandTotal, currency)}</p>
                          <StatusBadge status={inv.status} />
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-ink-secondary py-6 text-center">No invoices yet</p>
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
                        <p className="text-sm font-semibold text-status-successText">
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

          {tab === 'credits' && (
            <Card className="p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-ink">Credit Notes</h2>
                <Link to="/sales/returns" className="text-xs text-brand hover:underline font-medium">
                  Manage Sales Returns &amp; Credit Notes
                </Link>
              </div>
              {!(d.creditNotes ?? []).length ? (
                <p className="text-xs text-ink-secondary py-6 text-center">No credit notes issued</p>
              ) : (
                <div className="divide-y divide-line">
                  {d.creditNotes?.map((cn) => (
                    <div key={cn.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-medium text-ink">{cn.creditNoteNumber}</p>
                        <p className="text-ink-secondary">{formatDate(cn.issueDate)}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-ink">
                          Remaining: {formatCurrency(cn.remainingAmount, currency)} /{' '}
                          {formatCurrency(cn.totalAmount, currency)}
                        </p>
                        <StatusBadge status={cn.status} />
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
