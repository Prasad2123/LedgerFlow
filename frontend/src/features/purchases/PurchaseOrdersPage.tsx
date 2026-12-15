import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, PackageCheck, Plus, Trash2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  QuickAddProductModal,
  QuickAddSupplierModal,
  QuickAddWarehouseModal,
} from '../../components/quick-add';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginatedData, Product, Supplier, Warehouse } from '../../types/api';
import { formatCurrency, formatDate } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

interface PoRow {
  id: string;
  poNumber: string;
  orderDate: string;
  expectedDate: string | null;
  supplierId: string;
  supplierNameSnapshot: string;
  warehouseId: string;
  warehouseName: string;
  status: string;
  grandTotal: string;
}

interface PoDetail {
  purchaseOrder: PoRow & { notes: string | null };
  items: Array<{
    id: string;
    productId: string;
    productNameSnapshot: string;
    skuSnapshot: string;
    quantity: string;
    receivedQuantity: string;
    unitCost: string;
    lineTotal: string;
  }>;
}

export function PurchaseOrdersPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canManage = hasPermission('purchases:manage');
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [notes, setNotes] = useState('');
  const [submitForApproval, setSubmitForApproval] = useState(false);
  const [lines, setLines] = useState<Array<{ productId: string; quantity: string; unitCost: string }>>([
    { productId: '', quantity: '1', unitCost: '' },
  ]);
  const [supQuickOpen, setSupQuickOpen] = useState(false);
  const [supInitialName, setSupInitialName] = useState('');
  const [whQuickOpen, setWhQuickOpen] = useState(false);
  const [whInitialName, setWhInitialName] = useState('');
  const [prodQuickOpen, setProdQuickOpen] = useState(false);
  const [prodInitialName, setProdInitialName] = useState('');
  const [pendingProdLineIdx, setPendingProdLineIdx] = useState<number | null>(null);
  const [extraSuppliers, setExtraSuppliers] = useState<Supplier[]>([]);
  const [extraWarehouses, setExtraWarehouses] = useState<Warehouse[]>([]);
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);

  const listQ = useQuery({
    queryKey: ['purchase-orders', page, search, statusFilter],
    queryFn: () => {
      const p = new URLSearchParams({ page: String(page), limit: '15' });
      if (search) p.set('search', search);
      if (statusFilter) p.set('status', statusFilter);
      return apiClient.get<PaginatedData<PoRow>>(`/purchase-orders?${p.toString()}`);
    },
  });

  const detailQ = useQuery({
    queryKey: ['purchase-order', detailId],
    enabled: Boolean(detailId),
    queryFn: () => apiClient.get<PoDetail>(`/purchase-orders/${detailId}`),
  });

  const suppliersQ = useQuery({
    queryKey: ['suppliers-lookup-po'],
    enabled: createOpen,
    queryFn: () => apiClient.get<PaginatedData<Supplier>>('/suppliers?limit=200'),
  });

  const warehousesQ = useQuery({
    queryKey: ['warehouses-active'],
    enabled: createOpen,
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
  });

  const productsQ = useQuery({
    queryKey: ['products-lookup-po'],
    enabled: createOpen,
    queryFn: () => apiClient.get<PaginatedData<Product>>('/products?limit=200&status=active'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/purchase-orders', {
        supplierId,
        warehouseId: warehouseId || undefined,
        expectedDate: expectedDate || undefined,
        notes: notes || undefined,
        submitForApproval,
        items: lines
          .filter((l) => l.productId && Number(l.quantity) > 0)
          .map((l) => ({
            productId: l.productId,
            quantity: Number(l.quantity),
            unitCost: Number(l.unitCost || 0),
          })),
      }),
    onSuccess: () => {
      syncEntity(qc, 'purchaseOrders', { businessId: activeOrg?.organizationId });
      setCreateOpen(false);
      setSupplierId('');
      setNotes('');
      setLines([{ productId: '', quantity: '1', unitCost: '' }]);
      showToast('success', 'Purchase order created');
    },
    onError: (err) => {
      showToast('error', 'Failed to create PO', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'approved' | 'ordered' | 'cancelled' }) =>
      apiClient.post(`/purchase-orders/${id}/status`, { status }),
    onSuccess: (_, vars) => {
      syncEntity(qc, 'purchaseOrders', { businessId: activeOrg?.organizationId });
      qc.invalidateQueries({ queryKey: ['purchase-order', vars.id] });
      showToast('success', `Purchase order ${vars.status}`);
    },
    onError: (err) => {
      showToast('error', 'Status update failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const products = productsQ.data?.items ?? [];

  const columns: ColumnDef<PoRow>[] = [
    { key: 'poNumber', header: 'PO #', render: (p) => <span className="font-mono font-medium">{p.poNumber}</span> },
    { key: 'orderDate', header: 'Order Date', render: (p) => formatDate(p.orderDate) },
    { key: 'supplierNameSnapshot', header: 'Supplier', render: (p) => p.supplierNameSnapshot },
    { key: 'warehouseName', header: 'Warehouse', render: (p) => p.warehouseName },
    { key: 'grandTotal', header: 'Total', align: 'right', render: (p) => <span className="font-semibold">{formatCurrency(p.grandTotal, currency)}</span> },
    { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (p) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => setDetailId(p.id)}>
            <Eye className="w-3.5 h-3.5 mr-1" />
            View
          </Button>
          {canManage && ['approved', 'ordered', 'partially_received'].includes(p.status) && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => navigate(`/purchases/receipts?poId=${p.id}`)}
            >
              <PackageCheck className="w-3.5 h-3.5 mr-1" />
              Receive Goods
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase Orders"
        subtitle="Create supplier purchase orders, submit for approval, and receive stock via GRNs"
        actions={
          canManage ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />
              New Purchase Order
            </Button>
          ) : undefined
        }
      />

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={listQ.data?.items ?? []}
          rowKey={(p) => p.id}
          isLoading={listQ.isLoading}
          search={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          searchPlaceholder="Search PO # or supplier..."
          pagination={listQ.data?.pagination}
          onPageChange={setPage}
          filters={
            <div className="w-48">
              <Select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Statuses</option>
                <option value="draft">Draft</option>
                <option value="pending_approval">Pending Approval</option>
                <option value="approved">Approved</option>
                <option value="ordered">Ordered</option>
                <option value="partially_received">Partially Received</option>
                <option value="received">Received</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </div>
          }
        />
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Purchase Order" maxWidth="max-w-3xl">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Supplier"
              required
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              addNewLabel="Add New Supplier"
              onAddNew={
                hasPermission('suppliers:manage')
                  ? (q) => {
                      setSupInitialName(q);
                      setSupQuickOpen(true);
                    }
                  : undefined
              }
            >
              <option value="">Select supplier...</option>
              {mergeCreated(suppliersQ.data?.items, extraSuppliers).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select
              label="Destination Warehouse"
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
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
              <option value="">Default Warehouse</option>
              {mergeCreated(warehousesQ.data, extraWarehouses).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}{w.isShared ? ' [Shared]' : ''}
                </option>
              ))}
            </Select>
            <Input
              label="Expected Date"
              type="date"
              value={expectedDate}
              onChange={(e) => setExpectedDate(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-ink">PO Line Items</label>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setLines((p) => [...p, { productId: '', quantity: '1', unitCost: '' }])}
              >
                + Add Line
              </Button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-6">
                  <Select
                    value={line.productId}
                    onChange={(e) => {
                      const prod = mergeCreated(products, extraProducts).find((pr) => pr.id === e.target.value);
                      setLines((p) =>
                        p.map((x, i) =>
                          i === idx
                            ? { ...x, productId: e.target.value, unitCost: prod ? prod.purchasePrice : '' }
                            : x,
                        ),
                      );
                    }}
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
                    {mergeCreated(products, extraProducts).map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.name} ({pr.sku})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-2">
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
                <div className="col-span-3">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Unit Cost"
                    value={line.unitCost}
                    onChange={(e) =>
                      setLines((p) =>
                        p.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x)),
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
              checked={submitForApproval}
              onChange={(e) => setSubmitForApproval(e.target.checked)}
            />
            Submit immediately to Approval Queue
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Create Purchase Order
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title={detailQ.data ? `Purchase Order ${detailQ.data.purchaseOrder.poNumber}` : 'PO Details'}
        maxWidth="max-w-3xl"
      >
        {detailQ.isLoading || !detailQ.data ? (
          <p className="py-8 text-center text-sm text-ink-secondary">Loading PO...</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-canvas border border-line rounded-md p-3 text-xs">
              <div>
                <p className="text-ink-muted">Supplier</p>
                <p className="font-semibold text-ink">{detailQ.data.purchaseOrder.supplierNameSnapshot}</p>
              </div>
              <div>
                <p className="text-ink-muted">Warehouse</p>
                <p className="font-semibold text-ink">{detailQ.data.purchaseOrder.warehouseName}</p>
              </div>
              <div>
                <p className="text-ink-muted">Total</p>
                <p className="font-semibold text-ink">{formatCurrency(detailQ.data.purchaseOrder.grandTotal, currency)}</p>
              </div>
              <StatusBadge status={detailQ.data.purchaseOrder.status} />
            </div>

            <div className="border border-line rounded-md overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-canvas text-xs text-ink-secondary uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">Item</th>
                    <th className="px-3 py-2 text-right">Ordered</th>
                    <th className="px-3 py-2 text-right">Received</th>
                    <th className="px-3 py-2 text-right">Unit Cost</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {detailQ.data.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2">{it.productNameSnapshot}</td>
                      <td className="px-3 py-2 text-right font-mono">{it.quantity}</td>
                      <td className="px-3 py-2 text-right font-mono">{it.receivedQuantity}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(it.unitCost, currency)}</td>
                      <td className="px-3 py-2 text-right font-medium">{formatCurrency(it.lineTotal, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canManage && (
              <div className="flex flex-wrap justify-end gap-2">
                {detailQ.data.purchaseOrder.status === 'draft' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => statusMutation.mutate({ id: detailQ.data!.purchaseOrder.id, status: 'approved' })}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                    Approve PO
                  </Button>
                )}
                {detailQ.data.purchaseOrder.status === 'approved' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => statusMutation.mutate({ id: detailQ.data!.purchaseOrder.id, status: 'ordered' })}
                  >
                    Mark Ordered
                  </Button>
                )}
                {['draft', 'pending_approval', 'approved'].includes(detailQ.data.purchaseOrder.status) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => statusMutation.mutate({ id: detailQ.data!.purchaseOrder.id, status: 'cancelled' })}
                  >
                    <XCircle className="w-3.5 h-3.5 mr-1 text-status-danger" />
                    Cancel
                  </Button>
                )}
                {['approved', 'ordered', 'partially_received'].includes(detailQ.data.purchaseOrder.status) && (
                  <Button
                    size="sm"
                    onClick={() => navigate(`/purchases/receipts?poId=${detailQ.data!.purchaseOrder.id}`)}
                  >
                    <PackageCheck className="w-3.5 h-3.5 mr-1" />
                    Receive Stock (GRN)
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <QuickAddSupplierModal
        open={supQuickOpen}
        onClose={() => setSupQuickOpen(false)}
        initialName={supInitialName}
        onCreated={(sup) => {
          setExtraSuppliers((p) => [...p, sup]);
          setSupplierId(sup.id);
        }}
      />
      <QuickAddWarehouseModal
        open={whQuickOpen}
        onClose={() => setWhQuickOpen(false)}
        initialName={whInitialName}
        onCreated={(wh) => {
          setExtraWarehouses((p) => [...p, wh]);
          setWarehouseId(wh.id);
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
              prev.map((x, i) =>
                i === pendingProdLineIdx
                  ? { ...x, productId: prod.id, unitCost: String(prod.purchasePrice) }
                  : x,
              ),
            );
          }
          setPendingProdLineIdx(null);
        }}
      />
    </div>
  );
}
