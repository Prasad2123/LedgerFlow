import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Plus, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { WhatsAppShareButton } from '../../components/WhatsAppShareButton';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginatedData } from '../../types/api';
import { formatCurrency, formatDate } from '../../utils/format';

interface SalesReturnRow {
  id: string;
  returnNumber: string;
  returnDate: string;
  salesInvoiceId: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone?: string | null;
  reason: string;
  totalAmount: string;
  status: string;
}

interface CreditNoteRow {
  id: string;
  creditNoteNumber: string;
  issueDate: string;
  totalAmount: string;
  appliedAmount: string;
  remainingAmount: string;
  status: string;
  customerId: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  returnNumber: string | null;
}

interface InvoiceOption {
  id: string;
  invoiceNumber: string;
  customerId: string | null;
  customerNameSnapshot: string;
  balanceDue: string;
  status: string;
}

interface InvoiceDetailForReturn {
  invoice: InvoiceOption;
  items: Array<{
    id: string;
    productNameSnapshot: string;
    skuSnapshot: string;
    quantity: string;
    unitPrice: string;
  }>;
}

export function SalesReturnsPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const qc = useQueryClient();
  const canReturn = hasPermission('sales_returns:manage');
  const currency = activeOrg?.currency || 'INR';

  const [tab, setTab] = useState<'returns' | 'credits'>('returns');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(searchParams.get('invoiceId') || '');
  const [reason, setReason] = useState('');
  const [returnLines, setReturnLines] = useState<
    Record<string, { qty: string; condition: 'saleable' | 'damaged' }>
  >({});

  const [applyModalCn, setApplyModalCn] = useState<CreditNoteRow | null>(null);
  const [applyTargetInvoiceId, setApplyTargetInvoiceId] = useState('');
  const [applyAmount, setApplyAmount] = useState('');

  useEffect(() => {
    const qInv = searchParams.get('invoiceId');
    if (qInv && canReturn) {
      setSelectedInvoiceId(qInv);
      setCreateOpen(true);
    }
  }, [searchParams, canReturn]);

  const returnsQ = useQuery({
    queryKey: ['sales-returns', page, search],
    enabled: tab === 'returns',
    queryFn: () =>
      apiClient.get<PaginatedData<SalesReturnRow>>(
        `/sales-returns?page=${page}&limit=15&search=${encodeURIComponent(search)}`,
      ),
  });

  const creditNotesQ = useQuery({
    queryKey: ['credit-notes', page],
    enabled: tab === 'credits',
    queryFn: () => apiClient.get<PaginatedData<CreditNoteRow>>(`/credit-notes?page=${page}&limit=15`),
  });

  const invoicesQ = useQuery({
    queryKey: ['invoices-for-return'],
    enabled: createOpen || Boolean(applyModalCn),
    queryFn: () => apiClient.get<PaginatedData<InvoiceOption>>('/sales/invoices?limit=100'),
  });

  const invoiceDetailQ = useQuery({
    queryKey: ['invoice-for-return', selectedInvoiceId],
    enabled: createOpen && Boolean(selectedInvoiceId),
    queryFn: () => apiClient.get<InvoiceDetailForReturn>(`/sales/invoices/${selectedInvoiceId}`),
  });

  useEffect(() => {
    if (invoiceDetailQ.data) {
      const next: Record<string, { qty: string; condition: 'saleable' | 'damaged' }> = {};
      for (const it of invoiceDetailQ.data.items) {
        next[it.id] = { qty: '0', condition: 'saleable' };
      }
      setReturnLines(next);
    }
  }, [invoiceDetailQ.data]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/sales-returns', {
        salesInvoiceId: selectedInvoiceId,
        reason,
        items: Object.entries(returnLines)
          .filter(([, v]) => Number(v.qty) > 0)
          .map(([salesInvoiceItemId, v]) => ({
            salesInvoiceItemId,
            quantity: Number(v.qty),
            condition: v.condition,
          })),
      }),
    onSuccess: () => {
      syncEntity(qc, 'salesReturns', { businessId: activeOrg?.organizationId });
      setCreateOpen(false);
      setReason('');
      showToast('success', 'Sales return recorded & credit note issued');
    },
    onError: (err) => {
      showToast('error', 'Return failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const applyMutation = useMutation({
    mutationFn: () =>
      apiClient.post(`/credit-notes/${applyModalCn!.id}/apply`, {
        salesInvoiceId: applyTargetInvoiceId,
        amount: Number(applyAmount),
      }),
    onSuccess: () => {
      syncEntity(qc, 'creditNotes', { businessId: activeOrg?.organizationId });
      setApplyModalCn(null);
      showToast('success', 'Credit note applied to invoice');
    },
    onError: (err) => {
      showToast('error', 'Apply failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const finalizedInvoices = (invoicesQ.data?.items ?? []).filter((i) =>
    ['finalized', 'partially_paid', 'paid'].includes(i.status),
  );
  const unpaidInvoices = (invoicesQ.data?.items ?? []).filter(
    (i) =>
      ['finalized', 'partially_paid'].includes(i.status) &&
      Number(i.balanceDue) > 0 &&
      (!applyModalCn?.customerId || i.customerId === applyModalCn.customerId),
  );

  const returnCols: ColumnDef<SalesReturnRow>[] = [
    { key: 'returnNumber', header: 'Return #', render: (r) => <span className="font-mono font-medium">{r.returnNumber}</span> },
    { key: 'returnDate', header: 'Date', render: (r) => formatDate(r.returnDate) },
    { key: 'invoiceNumber', header: 'Original Invoice', render: (r) => <span className="font-mono text-xs">{r.invoiceNumber}</span> },
    { key: 'customerName', header: 'Customer', render: (r) => r.customerName },
    { key: 'reason', header: 'Reason', render: (r) => <span className="text-xs text-ink-secondary">{r.reason}</span> },
    { key: 'totalAmount', header: 'Credit Value', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(r.totalAmount, currency)}</span> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: 'Share',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end">
          <WhatsAppShareButton
            compact
            variant="ghost"
            documentType="SALES_RETURN"
            documentId={r.id}
            documentNumber={r.returnNumber}
            customerName={r.customerName}
            customerPhone={r.customerPhone}
            totalAmount={r.totalAmount}
            currency={currency}
          />
        </div>
      ),
    },
  ];

  const creditCols: ColumnDef<CreditNoteRow>[] = [
    { key: 'creditNoteNumber', header: 'Credit Note #', render: (c) => <span className="font-mono font-medium">{c.creditNoteNumber}</span> },
    { key: 'issueDate', header: 'Issued', render: (c) => formatDate(c.issueDate) },
    { key: 'returnNumber', header: 'Return Ref', render: (c) => <span className="font-mono text-xs">{c.returnNumber || '-'}</span> },
    { key: 'totalAmount', header: 'Total Credit', align: 'right', render: (c) => formatCurrency(c.totalAmount, currency) },
    { key: 'remainingAmount', header: 'Open Balance', align: 'right', render: (c) => <span className="font-semibold">{formatCurrency(c.remainingAmount, currency)}</span> },
    { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) => (
        <div className="flex justify-end gap-1.5">
          <WhatsAppShareButton
            compact
            variant="ghost"
            documentType="CREDIT_NOTE"
            documentId={c.id}
            documentNumber={c.creditNoteNumber}
            customerName={c.customerName}
            customerPhone={c.customerPhone}
            totalAmount={c.totalAmount}
            currency={currency}
          />
          {canReturn && Number(c.remainingAmount) > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setApplyModalCn(c);
                setApplyTargetInvoiceId('');
                setApplyAmount(c.remainingAmount);
              }}
            >
              <ArrowRight className="w-3.5 h-3.5 mr-1" />
              Apply to Invoice
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Returns & Credit Notes"
        subtitle="Record customer item returns with saleable/damaged stock disposition and apply credit notes"
        actions={
          canReturn ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />
              Record Sales Return
            </Button>
          ) : undefined
        }
      />

      <div className="flex gap-2 border-b border-line pb-2">
        <Button
          size="sm"
          variant={tab === 'returns' ? 'primary' : 'secondary'}
          onClick={() => {
            setTab('returns');
            setPage(1);
          }}
        >
          <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
          Sales Returns
        </Button>
        <Button
          size="sm"
          variant={tab === 'credits' ? 'primary' : 'secondary'}
          onClick={() => {
            setTab('credits');
            setPage(1);
          }}
        >
          Credit Notes
        </Button>
      </div>

      <Card className="p-0 overflow-hidden">
        {tab === 'returns' ? (
          <DataTable
            columns={returnCols}
            data={returnsQ.data?.items ?? []}
            rowKey={(r) => r.id}
            isLoading={returnsQ.isLoading}
            search={search}
            onSearchChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            searchPlaceholder="Search return # or invoice #..."
            pagination={returnsQ.data?.pagination}
            onPageChange={setPage}
          />
        ) : (
          <DataTable
            columns={creditCols}
            data={creditNotesQ.data?.items ?? []}
            rowKey={(c) => c.id}
            isLoading={creditNotesQ.isLoading}
            pagination={creditNotesQ.data?.pagination}
            onPageChange={setPage}
          />
        )}
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Record Sales Return" maxWidth="max-w-3xl">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          <Select
            label="Finalized Sales Invoice"
            required
            value={selectedInvoiceId}
            onChange={(e) => setSelectedInvoiceId(e.target.value)}
          >
            <option value="">Select finalized invoice...</option>
            {finalizedInvoices.map((inv) => (
              <option key={inv.id} value={inv.id}>
                {inv.invoiceNumber} | {inv.customerNameSnapshot}
              </option>
            ))}
          </Select>

          {invoiceDetailQ.data && (
            <div className="border border-line rounded-md overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-canvas text-xs text-ink-secondary uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">Item</th>
                    <th className="px-3 py-2 text-right">Billed Qty</th>
                    <th className="px-3 py-2 text-right">Return Qty</th>
                    <th className="px-3 py-2 text-left">Condition</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {invoiceDetailQ.data.items.map((it) => {
                    const st = returnLines[it.id] ?? { qty: '0', condition: 'saleable' };
                    return (
                      <tr key={it.id}>
                        <td className="px-3 py-2">
                          <span className="font-medium text-ink">{it.productNameSnapshot}</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{it.quantity}</td>
                        <td className="px-3 py-2 text-right">
                          <input
                            type="number"
                            min="0"
                            max={it.quantity}
                            step="0.01"
                            className="w-24 h-8 px-2 text-right rounded border border-line-strong bg-surface text-ink text-xs"
                            value={st.qty}
                            onChange={(e) =>
                              setReturnLines((p) => ({
                                ...p,
                                [it.id]: { ...st, qty: e.target.value },
                              }))
                            }
                          />
                        </td>
                        <td className="px-3 py-2">
                          <div className="w-48">
                            <Select
                              size="sm"
                              searchable={false}
                              aria-label="Return item condition"
                              value={st.condition}
                              onChange={(e) =>
                                setReturnLines((p) => ({
                                  ...p,
                                  [it.id]: {
                                    ...st,
                                    condition: e.target.value as 'saleable' | 'damaged',
                                  },
                                }))
                              }
                            >
                              <option value="saleable">Saleable (Restock)</option>
                              <option value="damaged">Damaged (Exclude Stock)</option>
                            </Select>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <Textarea
            label="Reason for Return"
            required
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Submit Return &amp; Issue Credit Note
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(applyModalCn)}
        onClose={() => setApplyModalCn(null)}
        title={`Apply Credit Note ${applyModalCn?.creditNoteNumber || ''}`}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            applyMutation.mutate();
          }}
        >
          <p className="text-xs text-ink-secondary">
            Available open balance:{' '}
            <strong className="text-ink">
              {formatCurrency(applyModalCn?.remainingAmount ?? 0, currency)}
            </strong>
          </p>
          <Select
            label="Target Unpaid Invoice"
            required
            value={applyTargetInvoiceId}
            onChange={(e) => setApplyTargetInvoiceId(e.target.value)}
          >
            <option value="">Select unpaid invoice...</option>
            {unpaidInvoices.map((inv) => (
              <option key={inv.id} value={inv.id}>
                {inv.invoiceNumber} | Due: {formatCurrency(inv.balanceDue, currency)}
              </option>
            ))}
          </Select>
          <Input
            label="Amount to Apply"
            type="number"
            min="0.01"
            step="0.01"
            required
            value={applyAmount}
            onChange={(e) => setApplyAmount(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setApplyModalCn(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={applyMutation.isPending}>
              Apply Credit
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
