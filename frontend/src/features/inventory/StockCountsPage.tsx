import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardCheck, Eye, Plus, Send, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { QuickAddWarehouseModal } from '../../components/quick-add';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginatedData, Warehouse } from '../../types/api';
import { formatDate } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

interface StockCountSummary {
  id: string;
  countNumber: string;
  warehouseId: string;
  warehouseName: string;
  status: string;
  notes: string | null;
  submittedAt: string | null;
  appliedAt: string | null;
  createdAt: string;
}

interface StockCountDetail extends StockCountSummary {
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    sku: string;
    variantName: string | null;
    expectedQuantity: string;
    physicalQuantity: string | null;
    varianceQuantity: string | null;
    remarks: string | null;
  }>;
}

export function StockCountsPage() {
  const { hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const canAdjust = hasPermission('inventory:adjust');
  const canApprove = hasPermission('approvals:manage');

  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [newWarehouseId, setNewWarehouseId] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [whQuickOpen, setWhQuickOpen] = useState(false);
  const [whInitialName, setWhInitialName] = useState('');
  const [extraWarehouses, setExtraWarehouses] = useState<Warehouse[]>([]);

  const [activeCountId, setActiveCountId] = useState<string | null>(null);
  const [draftCounts, setDraftCounts] = useState<Record<string, { qty: string; remarks: string }>>({});

  const listQ = useQuery({
    queryKey: ['stock-counts', page],
    queryFn: () => apiClient.get<PaginatedData<StockCountSummary>>(`/stock-counts?page=${page}&limit=15`),
  });

  const detailQ = useQuery({
    queryKey: ['stock-count', activeCountId],
    enabled: Boolean(activeCountId),
    queryFn: () => apiClient.get<StockCountDetail>(`/stock-counts/${activeCountId}`),
  });

  useEffect(() => {
    if (detailQ.data) {
      const next: Record<string, { qty: string; remarks: string }> = {};
      for (const it of detailQ.data.items) {
        next[it.id] = {
          qty: it.physicalQuantity ?? it.expectedQuantity,
          remarks: it.remarks ?? '',
        };
      }
      setDraftCounts(next);
    }
  }, [detailQ.data]);

  const warehousesQ = useQuery({
    queryKey: ['warehouses-active'],
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post<StockCountDetail>('/stock-counts', {
        warehouseId: newWarehouseId,
        notes: newNotes || undefined,
      }),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ['stock-counts'] });
      setCreateOpen(false);
      setNewNotes('');
      setActiveCountId(created.id);
      showToast('success', 'Stock count session started');
    },
    onError: (err) => {
      showToast('error', 'Failed to create session', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const saveEntriesMutation = useMutation({
    mutationFn: async () => {
      const entries = Object.entries(draftCounts).map(([itemId, val]) => ({
        itemId,
        countedQuantity: Number(val.qty || 0),
        remarks: val.remarks || null,
      }));
      return apiClient.put(`/stock-counts/${activeCountId}/items`, { entries });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['stock-count', activeCountId] });
      showToast('success', 'Physical counts saved');
    },
    onError: (err) => {
      showToast('error', 'Save failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const submitMutation = useMutation({
    mutationFn: () => apiClient.post(`/stock-counts/${activeCountId}/submit`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['stock-counts'] });
      qc.invalidateQueries({ queryKey: ['stock-count', activeCountId] });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      showToast('success', 'Stock count submitted for approval');
    },
    onError: (err) => {
      showToast('error', 'Submit failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => apiClient.post(`/stock-counts/${id}/approve`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['stock-counts'] });
      qc.invalidateQueries({ queryKey: ['stock-count', activeCountId] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['warehouses'] });
      showToast('success', 'Count variance approved & inventory updated');
    },
    onError: (err) => {
      showToast('error', 'Approval failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (id: string) => apiClient.post(`/stock-counts/${id}/reject`, { notes: 'Recount requested' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['stock-counts'] });
      qc.invalidateQueries({ queryKey: ['stock-count', activeCountId] });
      showToast('info', 'Stock count rejected');
    },
    onError: (err) => {
      showToast('error', 'Reject failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const columns: ColumnDef<StockCountSummary>[] = [
    { key: 'countNumber', header: 'Count #', render: (c) => <span className="font-mono font-medium">{c.countNumber}</span> },
    { key: 'warehouseName', header: 'Warehouse', render: (c) => c.warehouseName },
    { key: 'createdAt', header: 'Created', render: (c) => formatDate(c.createdAt) },
    { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) => (
        <div className="flex justify-end gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setActiveCountId(c.id)}>
            <Eye className="w-3.5 h-3.5 mr-1" />
            Open
          </Button>
          {canApprove && c.status === 'submitted' && (
            <>
              <Button size="sm" variant="primary" onClick={() => approveMutation.mutate(c.id)}>
                <Check className="w-3.5 h-3.5 mr-1" />
                Approve
              </Button>
              <Button size="sm" variant="ghost" onClick={() => rejectMutation.mutate(c.id)}>
                <X className="w-3.5 h-3.5 text-status-danger" />
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const session = detailQ.data;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Physical Stock Counts & Audits"
        subtitle="Create warehouse cycle-count sheets, record physical quantities, and post approved variances"
        actions={
          canAdjust ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />
              New Stock Count
            </Button>
          ) : undefined
        }
      />

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={listQ.data?.items ?? []}
          rowKey={(c) => c.id}
          isLoading={listQ.isLoading}
          pagination={listQ.data?.pagination}
          onPageChange={setPage}
          emptyTitle="No physical count sessions yet"
        />
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Start Stock Count Session">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          <Select
            label="Warehouse to Audit"
            required
            value={newWarehouseId}
            onChange={(e) => setNewWarehouseId(e.target.value)}
            addNewLabel="Add New Warehouse"
            onAddNew={
              hasPermission('warehouses:manage')
                ? (q) => {
                    setWhInitialName(q);
                    setWhQuickOpen(true);
                  }
                : undefined
            }
          >
            <option value="">Select warehouse...</option>
            {mergeCreated(warehousesQ.data, extraWarehouses).map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.code})
              </option>
            ))}
          </Select>
          <Textarea label="Notes" rows={2} value={newNotes} onChange={(e) => setNewNotes(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Create Count Sheet
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(activeCountId)}
        onClose={() => setActiveCountId(null)}
        title={session ? `Stock Count ${session.countNumber} (${session.warehouseName})` : 'Stock Count'}
        maxWidth="max-w-5xl"
      >
        {detailQ.isLoading || !session ? (
          <p className="py-8 text-center text-sm text-ink-secondary">Loading count sheet...</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-canvas border border-line rounded-md px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-brand" />
                <span>Status:</span>
                <StatusBadge status={session.status} />
              </div>
              <div className="flex gap-2">
                {session.status === 'draft' && canAdjust && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => saveEntriesMutation.mutate()}
                      isLoading={saveEntriesMutation.isPending}
                    >
                      Save Physical Counts
                    </Button>
                    <Button
                      size="sm"
                      onClick={async () => {
                        await saveEntriesMutation.mutateAsync();
                        submitMutation.mutate();
                      }}
                      isLoading={submitMutation.isPending}
                    >
                      <Send className="w-3.5 h-3.5 mr-1" />
                      Submit for Approval
                    </Button>
                  </>
                )}
                {session.status === 'submitted' && canApprove && (
                  <Button
                    size="sm"
                    onClick={() => approveMutation.mutate(session.id)}
                    isLoading={approveMutation.isPending}
                  >
                    <Check className="w-3.5 h-3.5 mr-1" />
                    Approve &amp; Apply Variances
                  </Button>
                )}
              </div>
            </div>

            <div className="border border-line rounded-md overflow-x-auto max-h-[55vh]">
              <table className="w-full text-sm">
                <thead className="bg-canvas text-xs text-ink-secondary uppercase sticky top-0">
                  <tr>
                    <th className="px-3 py-2 text-left">SKU</th>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 text-right">Expected</th>
                    <th className="px-3 py-2 text-right">Physical Count</th>
                    <th className="px-3 py-2 text-right">Variance</th>
                    <th className="px-3 py-2 text-left">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {session.items.map((it) => {
                    const draft = draftCounts[it.id] ?? { qty: it.expectedQuantity, remarks: '' };
                    const variance =
                      session.status === 'draft'
                        ? Number(draft.qty || 0) - Number(it.expectedQuantity)
                        : Number(it.varianceQuantity ?? 0);
                    return (
                      <tr key={it.id}>
                        <td className="px-3 py-2 font-mono text-xs">{it.sku}</td>
                        <td className="px-3 py-2">
                          <span className="font-medium text-ink">{it.productName}</span>
                          {it.variantName && <span className="text-xs text-ink-muted ml-1">({it.variantName})</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{it.expectedQuantity}</td>
                        <td className="px-3 py-2 text-right">
                          {session.status === 'draft' && canAdjust ? (
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              className="w-24 h-8 px-2 text-right rounded border border-line-strong bg-surface text-ink text-xs"
                              value={draft.qty}
                              onChange={(e) =>
                                setDraftCounts((p) => ({
                                  ...p,
                                  [it.id]: { ...draft, qty: e.target.value },
                                }))
                              }
                            />
                          ) : (
                            <span className="font-mono">{it.physicalQuantity ?? '—'}</span>
                          )}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono font-medium ${
                            variance > 0
                              ? 'text-status-success'
                              : variance < 0
                                ? 'text-status-danger'
                                : 'text-ink-muted'
                          }`}
                        >
                          {variance > 0 ? `+${variance.toFixed(2)}` : variance.toFixed(2)}
                        </td>
                        <td className="px-3 py-2">
                          {session.status === 'draft' && canAdjust ? (
                            <input
                              type="text"
                              placeholder="Optional note"
                              className="w-full h-8 px-2 rounded border border-line-strong bg-surface text-ink text-xs"
                              value={draft.remarks}
                              onChange={(e) =>
                                setDraftCounts((p) => ({
                                  ...p,
                                  [it.id]: { ...draft, remarks: e.target.value },
                                }))
                              }
                            />
                          ) : (
                            <span className="text-xs text-ink-secondary">{it.remarks || '—'}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <QuickAddWarehouseModal
        open={whQuickOpen}
        onClose={() => setWhQuickOpen(false)}
        initialName={whInitialName}
        onCreated={(wh) => {
          setExtraWarehouses((p) => [...p, wh]);
          setNewWarehouseId(wh.id);
        }}
      />
    </div>
  );
}
