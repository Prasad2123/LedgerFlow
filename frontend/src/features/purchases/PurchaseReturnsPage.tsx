import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Plus, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginatedData } from '../../types/api';
import { formatCurrency, formatDate } from '../../utils/format';

interface PurchaseReturnRow {
  id: string;
  returnNumber: string;
  returnDate: string;
  purchaseNumber: string;
  supplierName: string;
  reason: string;
  totalAmount: string;
  status: string;
}

interface DebitNoteRow {
  id: string;
  debitNoteNumber: string;
  issueDate: string;
  totalAmount: string;
  remainingAmount: string;
  status: string;
  supplierId: string;
  supplierName: string;
  returnNumber: string | null;
}

interface PurchaseOption {
  id: string;
  purchaseNumber: string;
  supplierId: string;
  supplierNameSnapshot: string;
  balanceDue: string;
  status: string;
}

interface PurchaseDetailForReturn {
  purchase: PurchaseOption;
  items: Array<{
    id: string;
    productNameSnapshot: string;
    quantity: string;
    unitCost: string;
  }>;
}

export function PurchaseReturnsPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const canReturn = hasPermission('purchase_returns:manage');
  const currency = activeOrg?.currency || 'INR';

  const [tab, setTab] = useState<'returns' | 'debits'>('returns');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedPurchaseId, setSelectedPurchaseId] = useState('');
  const [reason, setReason] = useState('');
  const [returnQtys, setReturnQtys] = useState<Record<string, string>>({});

  const [applyModalDn, setApplyModalDn] = useState<DebitNoteRow | null>(null);
  const [applyTargetPurchaseId, setApplyTargetPurchaseId] = useState('');
  const [applyAmount, setApplyAmount] = useState('');

  const returnsQ = useQuery({
    queryKey: ['purchase-returns', page, search],
    enabled: tab === 'returns',
    queryFn: () =>
      apiClient.get<PaginatedData<PurchaseReturnRow>>(
        `/purchase-returns?page=${page}&limit=15&search=${encodeURIComponent(search)}`,
      ),
  });

  const debitNotesQ = useQuery({
    queryKey: ['debit-notes', page],
    enabled: tab === 'debits',
    queryFn: () => apiClient.get<PaginatedData<DebitNoteRow>>(`/debit-notes?page=${page}&limit=15`),
  });

  const purchasesQ = useQuery({
    queryKey: ['purchases-for-return'],
    enabled: createOpen || Boolean(applyModalDn),
    queryFn: () => apiClient.get<PaginatedData<PurchaseOption>>('/purchases?limit=100'),
  });

  const purchaseDetailQ = useQuery({
    queryKey: ['purchase-for-return', selectedPurchaseId],
    enabled: createOpen && Boolean(selectedPurchaseId),
    queryFn: () => apiClient.get<PurchaseDetailForReturn>(`/purchases/${selectedPurchaseId}`),
  });

  useEffect(() => {
    if (purchaseDetailQ.data) {
      const next: Record<string, string> = {};
      for (const it of purchaseDetailQ.data.items) {
        next[it.id] = '0';
      }
      setReturnQtys(next);
    }
  }, [purchaseDetailQ.data]);

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/purchase-returns', {
        purchaseId: selectedPurchaseId,
        reason,
        items: Object.entries(returnQtys)
          .filter(([, q]) => Number(q) > 0)
          .map(([purchaseItemId, q]) => ({
            purchaseItemId,
            quantity: Number(q),
          })),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchase-returns'] });
      qc.invalidateQueries({ queryKey: ['debit-notes'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      setCreateOpen(false);
      setReason('');
      showToast('success', 'Purchase return recorded & debit note issued');
    },
    onError: (err) => {
      showToast('error', 'Return failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const applyMutation = useMutation({
    mutationFn: () =>
      apiClient.post(`/debit-notes/${applyModalDn!.id}/apply`, {
        purchaseId: applyTargetPurchaseId,
        amount: Number(applyAmount),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['debit-notes'] });
      qc.invalidateQueries({ queryKey: ['purchases'] });
      setApplyModalDn(null);
      showToast('success', 'Debit note applied to bill');
    },
    onError: (err) => {
      showToast('error', 'Apply failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const receivedBills = (purchasesQ.data?.items ?? []).filter((p) =>
    ['received', 'partially_paid', 'paid'].includes(p.status),
  );
  const unpaidBills = (purchasesQ.data?.items ?? []).filter(
    (p) =>
      ['received', 'partially_paid'].includes(p.status) &&
      Number(p.balanceDue) > 0 &&
      (!applyModalDn || p.supplierId === applyModalDn.supplierId),
  );

  const returnCols: ColumnDef<PurchaseReturnRow>[] = [
    { key: 'returnNumber', header: 'Return #', render: (r) => <span className="font-mono font-medium">{r.returnNumber}</span> },
    { key: 'returnDate', header: 'Date', render: (r) => formatDate(r.returnDate) },
    { key: 'purchaseNumber', header: 'Bill #', render: (r) => <span className="font-mono text-xs">{r.purchaseNumber}</span> },
    { key: 'supplierName', header: 'Supplier', render: (r) => r.supplierName },
    { key: 'reason', header: 'Reason', render: (r) => <span className="text-xs text-ink-secondary">{r.reason}</span> },
    { key: 'totalAmount', header: 'Debit Value', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(r.totalAmount, currency)}</span> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
  ];

  const debitCols: ColumnDef<DebitNoteRow>[] = [
    { key: 'debitNoteNumber', header: 'Debit Note #', render: (d) => <span className="font-mono font-medium">{d.debitNoteNumber}</span> },
    { key: 'issueDate', header: 'Issued', render: (d) => formatDate(d.issueDate) },
    { key: 'supplierName', header: 'Supplier', render: (d) => d.supplierName },
    { key: 'totalAmount', header: 'Total Debit', align: 'right', render: (d) => formatCurrency(d.totalAmount, currency) },
    { key: 'remainingAmount', header: 'Open Balance', align: 'right', render: (d) => <span className="font-semibold">{formatCurrency(d.remainingAmount, currency)}</span> },
    { key: 'status', header: 'Status', render: (d) => <StatusBadge status={d.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (d) =>
        canReturn && Number(d.remainingAmount) > 0 ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setApplyModalDn(d);
              setApplyTargetPurchaseId('');
              setApplyAmount(d.remainingAmount);
            }}
          >
            <ArrowRight className="w-3.5 h-3.5 mr-1" />
            Apply to Bill
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase Returns & Debit Notes"
        subtitle="Return received stock to suppliers and adjust supplier debit notes against open bills"
        actions={
          canReturn ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />
              Record Purchase Return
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
          Purchase Returns
        </Button>
        <Button
          size="sm"
          variant={tab === 'debits' ? 'primary' : 'secondary'}
          onClick={() => {
            setTab('debits');
            setPage(1);
          }}
        >
          Debit Notes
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
            searchPlaceholder="Search return # or bill #..."
            pagination={returnsQ.data?.pagination}
            onPageChange={setPage}
          />
        ) : (
          <DataTable
            columns={debitCols}
            data={debitNotesQ.data?.items ?? []}
            rowKey={(d) => d.id}
            isLoading={debitNotesQ.isLoading}
            pagination={debitNotesQ.data?.pagination}
            onPageChange={setPage}
          />
        )}
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Record Purchase Return" maxWidth="max-w-3xl">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          <Select
            label="Purchase Bill"
            required
            value={selectedPurchaseId}
            onChange={(e) => setSelectedPurchaseId(e.target.value)}
          >
            <option value="">Select received bill...</option>
            {receivedBills.map((b) => (
              <option key={b.id} value={b.id}>
                {b.purchaseNumber} — {b.supplierNameSnapshot}
              </option>
            ))}
          </Select>

          {purchaseDetailQ.data && (
            <div className="border border-line rounded-md overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-canvas text-xs text-ink-secondary uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">Item</th>
                    <th className="px-3 py-2 text-right">Purchased Qty</th>
                    <th className="px-3 py-2 text-right">Return Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {purchaseDetailQ.data.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2">{it.productNameSnapshot}</td>
                      <td className="px-3 py-2 text-right font-mono">{it.quantity}</td>
                      <td className="px-3 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          max={it.quantity}
                          step="0.01"
                          className="w-24 h-8 px-2 text-right rounded border border-line-strong bg-surface text-ink text-xs"
                          value={returnQtys[it.id] ?? '0'}
                          onChange={(e) =>
                            setReturnQtys((p) => ({ ...p, [it.id]: e.target.value }))
                          }
                        />
                      </td>
                    </tr>
                  ))}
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
              Submit Return &amp; Issue Debit Note
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(applyModalDn)}
        onClose={() => setApplyModalDn(null)}
        title={`Apply Debit Note ${applyModalDn?.debitNoteNumber || ''}`}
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
              {formatCurrency(applyModalDn?.remainingAmount ?? 0, currency)}
            </strong>
          </p>
          <Select
            label="Target Unpaid Purchase Bill"
            required
            value={applyTargetPurchaseId}
            onChange={(e) => setApplyTargetPurchaseId(e.target.value)}
          >
            <option value="">Select unpaid bill...</option>
            {unpaidBills.map((b) => (
              <option key={b.id} value={b.id}>
                {b.purchaseNumber} — Due: {formatCurrency(b.balanceDue, currency)}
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
            <Button type="button" variant="secondary" onClick={() => setApplyModalDn(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={applyMutation.isPending}>
              Apply Debit
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
