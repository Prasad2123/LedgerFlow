import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, CheckCircle2, Eye, Plus, Send, Trash2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { QuickAddProductModal, QuickAddWarehouseModal } from '../../components/quick-add';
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
import type { PaginatedData, Product, Warehouse } from '../../types/api';
import { formatDate } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

interface TransferRow {
  id: string;
  transferNumber: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseName: string;
  status: string;
  notes: string | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  createdAt: string;
}

interface TransferDetail extends TransferRow {
  fromWarehouse?: { id: string; name: string; code: string };
  toWarehouse?: { id: string; name: string; code: string };
  createdByName: string;
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    sku: string;
    variantName: string | null;
    quantity: string;
    receivedQuantity: string;
  }>;
}

export function TransfersPage() {
  const { hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const canManage = hasPermission('transfers:manage');

  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const [fromWarehouseId, setFromWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [dispatchImmediately, setDispatchImmediately] = useState(true);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Array<{ productId: string; quantity: string }>>([
    { productId: '', quantity: '1' },
  ]);
  const [whQuickOpen, setWhQuickOpen] = useState(false);
  const [whInitialName, setWhInitialName] = useState('');
  const [whTarget, setWhTarget] = useState<'from' | 'to'>('from');
  const [prodQuickOpen, setProdQuickOpen] = useState(false);
  const [prodInitialName, setProdInitialName] = useState('');
  const [pendingProdLineIdx, setPendingProdLineIdx] = useState<number | null>(null);
  const [extraWarehouses, setExtraWarehouses] = useState<Warehouse[]>([]);
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);

  const listQ = useQuery({
    queryKey: ['transfers', page, statusFilter],
    queryFn: () =>
      apiClient.get<PaginatedData<TransferRow>>(
        `/transfers?page=${page}&limit=15${statusFilter ? `&status=${statusFilter}` : ''}`,
      ),
  });

  const detailQ = useQuery({
    queryKey: ['transfer', detailId],
    enabled: Boolean(detailId),
    queryFn: () => apiClient.get<TransferDetail>(`/transfers/${detailId}`),
  });

  const warehousesQ = useQuery({
    queryKey: ['warehouses-active'],
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
  });

  const productsQ = useQuery({
    queryKey: ['products-lookup-transfer'],
    enabled: createOpen,
    queryFn: () => apiClient.get<PaginatedData<Product>>('/products?limit=200&status=active'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/transfers', {
        fromWarehouseId,
        toWarehouseId,
        dispatchImmediately,
        notes: notes || undefined,
        items: lines
          .filter((l) => l.productId && Number(l.quantity) > 0)
          .map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transfers'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['inventory'] });
      setCreateOpen(false);
      setNotes('');
      setLines([{ productId: '', quantity: '1' }]);
      showToast('success', 'Stock transfer created');
    },
    onError: (err) => {
      showToast('error', 'Transfer failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'dispatch' | 'receive' | 'cancel' }) =>
      apiClient.post(`/transfers/${id}/${action}`),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ['transfers'] });
      qc.invalidateQueries({ queryKey: ['transfer', vars.id] });
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['warehouses'] });
      showToast('success', `Transfer ${vars.action}ed`);
    },
    onError: (err) => {
      showToast('error', 'Action failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const columns: ColumnDef<TransferRow>[] = [
    {
      key: 'transferNumber',
      header: 'Transfer #',
      render: (t) => <span className="font-mono font-medium text-ink">{t.transferNumber}</span>,
    },
    {
      key: 'route',
      header: 'Route',
      render: (t) => (
        <div className="flex items-center gap-1.5 text-sm">
          <span className="font-medium text-ink">{t.fromWarehouseName}</span>
          <ArrowRightLeft className="w-3.5 h-3.5 text-ink-muted" />
          <span className="font-medium text-ink">{t.toWarehouseName}</span>
        </div>
      ),
    },
    { key: 'createdAt', header: 'Created', render: (t) => formatDate(t.createdAt) },
    { key: 'status', header: 'Status', render: (t) => <StatusBadge status={t.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (t) => (
        <div className="flex justify-end gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setDetailId(t.id)}>
            <Eye className="w-3.5 h-3.5 mr-1" />
            View
          </Button>
          {canManage && t.status === 'draft' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => actionMutation.mutate({ id: t.id, action: 'dispatch' })}
              disabled={actionMutation.isPending}
            >
              <Send className="w-3.5 h-3.5 mr-1" />
              Dispatch
            </Button>
          )}
          {canManage && t.status === 'in_transit' && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => actionMutation.mutate({ id: t.id, action: 'receive' })}
              disabled={actionMutation.isPending}
            >
              <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
              Receive
            </Button>
          )}
          {canManage && ['draft', 'in_transit'].includes(t.status) && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => actionMutation.mutate({ id: t.id, action: 'cancel' })}
              disabled={actionMutation.isPending}
            >
              <XCircle className="w-3.5 h-3.5 text-status-danger" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const warehouses = warehousesQ.data ?? [];
  const products = productsQ.data?.items ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inter-Warehouse Stock Transfers"
        subtitle="Move inventory between warehouses with full in-transit tracking and ledger audit"
        actions={
          canManage ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />
              New Transfer
            </Button>
          ) : undefined
        }
      />

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={listQ.data?.items ?? []}
          rowKey={(t) => t.id}
          isLoading={listQ.isLoading}
          pagination={listQ.data?.pagination}
          onPageChange={setPage}
          filters={
            <div className="w-44">
              <Select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Statuses</option>
                <option value="draft">Draft</option>
                <option value="in_transit">In Transit</option>
                <option value="received">Received</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </div>
          }
        />
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Stock Transfer" maxWidth="max-w-3xl">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Source Warehouse"
              required
              value={fromWarehouseId}
              onChange={(e) => setFromWarehouseId(e.target.value)}
              addNewLabel="Add New Warehouse"
              onAddNew={
                hasPermission('warehouses:manage')
                  ? (q) => {
                      setWhTarget('from');
                      setWhInitialName(q);
                      setWhQuickOpen(true);
                    }
                  : undefined
              }
            >
              <option value="">Select source...</option>
              {mergeCreated(warehouses, extraWarehouses).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.code})
                </option>
              ))}
            </Select>
            <Select
              label="Destination Warehouse"
              required
              value={toWarehouseId}
              onChange={(e) => setToWarehouseId(e.target.value)}
              addNewLabel="Add New Warehouse"
              onAddNew={
                hasPermission('warehouses:manage')
                  ? (q) => {
                      setWhTarget('to');
                      setWhInitialName(q);
                      setWhQuickOpen(true);
                    }
                  : undefined
              }
            >
              <option value="">Select destination...</option>
              {mergeCreated(warehouses, extraWarehouses)
                .filter((w) => w.id !== fromWarehouseId)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </option>
                ))}
            </Select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-ink">Transfer Items</label>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setLines((p) => [...p, { productId: '', quantity: '1' }])}
              >
                + Add Item
              </Button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-8">
                  <Select
                    value={line.productId}
                    onChange={(e) =>
                      setLines((p) =>
                        p.map((x, i) => (i === idx ? { ...x, productId: e.target.value } : x)),
                      )
                    }
                    addNewLabel="Add New Product"
                    onAddNew={
                      hasPermission('products:create')
                        ? (q) => {
                            setProdInitialName(q);
                            setPendingProdLineIdx(idx);
                            setProdQuickOpen(true);
                          }
                        : undefined
                    }
                  >
                    <option value="">Select product...</option>
                    {mergeCreated(products, extraProducts).map((prod) => (
                      <option key={prod.id} value={prod.id}>
                        {prod.name} ({prod.sku}) — Total Stock: {prod.currentStock}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-3">
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((p) =>
                        p.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)),
                      )
                    }
                  />
                </div>
                <div className="col-span-1 flex justify-end">
                  {lines.length > 1 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="w-4 h-4 text-status-danger" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <Textarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />

          <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={dispatchImmediately}
              onChange={(e) => setDispatchImmediately(e.target.checked)}
            />
            Dispatch immediately (deducts source warehouse &amp; marks stock In Transit)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Create Transfer
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title={detailQ.data ? `Transfer ${detailQ.data.transferNumber}` : 'Transfer Details'}
        maxWidth="max-w-3xl"
      >
        {detailQ.isLoading || !detailQ.data ? (
          <p className="text-sm text-ink-secondary py-6 text-center">Loading transfer...</p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-canvas border border-line rounded-md p-3 text-xs">
              <div>
                <p className="text-ink-muted">Source</p>
                <p className="font-medium text-ink">{detailQ.data.fromWarehouse?.name}</p>
              </div>
              <div>
                <p className="text-ink-muted">Destination</p>
                <p className="font-medium text-ink">{detailQ.data.toWarehouse?.name}</p>
              </div>
              <div>
                <p className="text-ink-muted">Status</p>
                <StatusBadge status={detailQ.data.status} />
              </div>
              <div>
                <p className="text-ink-muted">Created By</p>
                <p className="font-medium text-ink">{detailQ.data.createdByName}</p>
              </div>
            </div>
            <div className="border border-line rounded-md overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-canvas text-xs text-ink-secondary uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">SKU</th>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {detailQ.data.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2 font-mono text-xs">{it.sku}</td>
                      <td className="px-3 py-2">
                        {it.productName}
                        {it.variantName && <span className="text-xs text-ink-muted ml-1">({it.variantName})</span>}
                      </td>
                      <td className="px-3 py-2 text-right">{it.quantity}</td>
                      <td className="px-3 py-2 text-right">{it.receivedQuantity}</td>
                    </tr>
                  ))}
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
          if (whTarget === 'from') setFromWarehouseId(wh.id);
          else setToWarehouseId(wh.id);
        }}
      />
      <QuickAddProductModal
        open={prodQuickOpen}
        onClose={() => {
          setProdQuickOpen(false);
          setPendingProdLineIdx(null);
        }}
        initialName={prodInitialName}
        onCreated={(prod) => {
          setExtraProducts((p) => [...p, prod]);
          if (pendingProdLineIdx !== null) {
            setLines((prev) =>
              prev.map((x, i) => (i === pendingProdLineIdx ? { ...x, productId: prod.id } : x)),
            );
          }
          setPendingProdLineIdx(null);
        }}
      />
    </div>
  );
}
