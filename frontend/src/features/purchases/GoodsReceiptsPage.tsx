import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, FileText, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  QuickAddProductModal,
  QuickAddSupplierModal,
  QuickAddWarehouseModal,
} from '../../components/quick-add';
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

interface GrnRow {
  id: string;
  grnNumber: string;
  receiptDate: string;
  purchaseOrderId: string | null;
  poNumber: string | null;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  warehouseName: string;
  notes: string | null;
}

interface GrnDetail {
  goodsReceipt: GrnRow;
  items: Array<{
    id: string;
    productName: string;
    sku: string;
    receivedQuantity: string;
    damagedQuantity: string;
    unitCost: string;
    batchNumber: string | null;
    expiryDate: string | null;
  }>;
  linkedBill: { id: string; purchaseNumber: string } | null;
}

interface GrnLineDraft {
  purchaseOrderItemId?: string | null;
  productId: string;
  receivedQuantity: string;
  damagedQuantity: string;
  unitCost: string;
  batchNumber: string;
  expiryDate: string;
}

export function GoodsReceiptsPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canManage = hasPermission('purchases:manage');
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const [purchaseOrderId, setPurchaseOrderId] = useState(searchParams.get('poId') || '');
  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [notes, setNotes] = useState('');
  const [createPurchaseBill, setCreatePurchaseBill] = useState(true);
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [lines, setLines] = useState<GrnLineDraft[]>([
    { productId: '', receivedQuantity: '1', damagedQuantity: '0', unitCost: '0', batchNumber: '', expiryDate: '' },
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

  useEffect(() => {
    const qPo = searchParams.get('poId');
    if (qPo && canManage) {
      setPurchaseOrderId(qPo);
      setCreateOpen(true);
    }
  }, [searchParams, canManage]);

  const listQ = useQuery({
    queryKey: ['goods-receipts', page, search],
    queryFn: () =>
      apiClient.get<PaginatedData<GrnRow>>(
        `/goods-receipts?page=${page}&limit=15&search=${encodeURIComponent(search)}`,
      ),
  });

  const detailQ = useQuery({
    queryKey: ['goods-receipt', detailId],
    enabled: Boolean(detailId),
    queryFn: () => apiClient.get<GrnDetail>(`/goods-receipts/${detailId}`),
  });

  const poDetailQ = useQuery({
    queryKey: ['po-for-grn', purchaseOrderId],
    enabled: createOpen && Boolean(purchaseOrderId),
    queryFn: () =>
      apiClient.get<{
        purchaseOrder: { id: string; supplierId: string; warehouseId: string };
        items: Array<{
          id: string;
          productId: string;
          quantity: string;
          receivedQuantity: string;
          unitCost: string;
        }>;
      }>(`/purchase-orders/${purchaseOrderId}`),
  });

  useEffect(() => {
    if (poDetailQ.data && purchaseOrderId) {
      setSupplierId(poDetailQ.data.purchaseOrder.supplierId);
      setWarehouseId(poDetailQ.data.purchaseOrder.warehouseId);
      const poLines = poDetailQ.data.items
        .map((it) => ({
          purchaseOrderItemId: it.id,
          productId: it.productId,
          receivedQuantity: String(Math.max(0, Number(it.quantity) - Number(it.receivedQuantity))),
          damagedQuantity: '0',
          unitCost: it.unitCost,
          batchNumber: '',
          expiryDate: '',
        }))
        .filter((l) => Number(l.receivedQuantity) > 0);
      if (poLines.length > 0) setLines(poLines);
    }
  }, [poDetailQ.data, purchaseOrderId]);

  const suppliersQ = useQuery({
    queryKey: ['suppliers-lookup-grn'],
    enabled: createOpen,
    queryFn: () => apiClient.get<PaginatedData<Supplier>>('/suppliers?limit=200'),
  });

  const warehousesQ = useQuery({
    queryKey: ['warehouses-active'],
    enabled: createOpen,
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
  });

  const productsQ = useQuery({
    queryKey: ['products-lookup-grn'],
    enabled: createOpen,
    queryFn: () => apiClient.get<PaginatedData<Product>>('/products?limit=200&status=active'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/goods-receipts', {
        supplierId,
        purchaseOrderId: purchaseOrderId || null,
        warehouseId: warehouseId || undefined,
        notes: notes || undefined,
        createPurchaseBill,
        supplierInvoiceNumber: supplierInvoiceNumber || undefined,
        items: lines
          .filter((l) => l.productId && (Number(l.receivedQuantity) > 0 || Number(l.damagedQuantity) > 0))
          .map((l) => ({
            purchaseOrderItemId: l.purchaseOrderItemId || null,
            productId: l.productId,
            receivedQuantity: Number(l.receivedQuantity || 0),
            damagedQuantity: Number(l.damagedQuantity || 0),
            unitCost: Number(l.unitCost || 0),
            batchNumber: l.batchNumber || undefined,
            expiryDate: l.expiryDate || undefined,
          })),
      }),
    onSuccess: () => {
      syncEntity(qc, 'purchases', { businessId: activeOrg?.organizationId });
      syncEntity(qc, 'purchaseOrders', { businessId: activeOrg?.organizationId });
      setCreateOpen(false);
      setPurchaseOrderId('');
      setNotes('');
      showToast('success', 'Goods receipt posted & stock updated');
    },
    onError: (err) => {
      showToast('error', 'GRN failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const createBillMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.post<{ id: string; purchaseNumber: string }>(`/goods-receipts/${id}/create-bill`, {}),
    onSuccess: (bill) => {
      syncEntity(qc, 'purchases', { businessId: activeOrg?.organizationId });
      qc.invalidateQueries({ queryKey: ['goods-receipt', detailId] });
      showToast('success', `Purchase Bill ${bill.purchaseNumber} created`);
      navigate(`/purchases/${bill.id}`);
    },
    onError: (err) => {
      showToast('error', 'Bill creation failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const products = productsQ.data?.items ?? [];

  const columns: ColumnDef<GrnRow>[] = [
    { key: 'grnNumber', header: 'GRN #', render: (g) => <span className="font-mono font-medium">{g.grnNumber}</span> },
    { key: 'receiptDate', header: 'Date', render: (g) => formatDate(g.receiptDate) },
    { key: 'poNumber', header: 'PO Ref', render: (g) => <span className="font-mono text-xs">{g.poNumber || 'Direct'}</span> },
    { key: 'supplierName', header: 'Supplier', render: (g) => g.supplierName },
    { key: 'warehouseName', header: 'Warehouse', render: (g) => g.warehouseName },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (g) => (
        <Button size="sm" variant="ghost" onClick={() => setDetailId(g.id)}>
          <Eye className="w-3.5 h-3.5 mr-1" />
          Details
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Goods Receipts (GRN)"
        subtitle="Receive supplier shipments into warehouses, record damaged quantities & batch/expiry details"
        actions={
          canManage ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />
              Record Goods Receipt
            </Button>
          ) : undefined
        }
      />

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={listQ.data?.items ?? []}
          rowKey={(g) => g.id}
          isLoading={listQ.isLoading}
          search={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          searchPlaceholder="Search GRN # or supplier..."
          pagination={listQ.data?.pagination}
          onPageChange={setPage}
        />
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Record Goods Receipt Note (GRN)" maxWidth="max-w-5xl">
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
              label="Warehouse"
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
              label="Supplier Bill Ref (Optional)"
              value={supplierInvoiceNumber}
              onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-ink">Received Items &amp; Batches</label>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setLines((p) => [
                    ...p,
                    { productId: '', receivedQuantity: '1', damagedQuantity: '0', unitCost: '0', batchNumber: '', expiryDate: '' },
                  ])
                }
              >
                + Add Line
              </Button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end bg-canvas p-2 rounded border border-line">
                <div className="col-span-4">
                  <Select
                    label={idx === 0 ? 'Product' : undefined}
                    value={line.productId}
                    onChange={(e) => {
                      const prod = mergeCreated(products, extraProducts).find((pr) => pr.id === e.target.value);
                      setLines((p) =>
                        p.map((x, i) =>
                          i === idx
                            ? { ...x, productId: e.target.value, unitCost: prod ? prod.purchasePrice : '0' }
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
                    label={idx === 0 ? 'Good Qty' : undefined}
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.receivedQuantity}
                    onChange={(e) =>
                      setLines((p) =>
                        p.map((x, i) => (i === idx ? { ...x, receivedQuantity: e.target.value } : x)),
                      )
                    }
                  />
                </div>
                <div className="col-span-1">
                  <Input
                    label={idx === 0 ? 'Dmg' : undefined}
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.damagedQuantity}
                    onChange={(e) =>
                      setLines((p) =>
                        p.map((x, i) => (i === idx ? { ...x, damagedQuantity: e.target.value } : x)),
                      )
                    }
                  />
                </div>
                <div className="col-span-2">
                  <Input
                    label={idx === 0 ? 'Cost' : undefined}
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.unitCost}
                    onChange={(e) =>
                      setLines((p) =>
                        p.map((x, i) => (i === idx ? { ...x, unitCost: e.target.value } : x)),
                      )
                    }
                  />
                </div>
                <div className="col-span-2">
                  <Input
                    label={idx === 0 ? 'Batch #' : undefined}
                    placeholder="Optional"
                    value={line.batchNumber}
                    onChange={(e) =>
                      setLines((p) =>
                        p.map((x, i) => (i === idx ? { ...x, batchNumber: e.target.value } : x)),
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
              checked={createPurchaseBill}
              onChange={(e) => setCreatePurchaseBill(e.target.checked)}
            />
            Automatically create supplier Purchase Bill for received quantities
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Post Goods Receipt
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title={detailQ.data ? `GRN ${detailQ.data.goodsReceipt.grnNumber}` : 'GRN Details'}
        maxWidth="max-w-3xl"
      >
        {detailQ.isLoading || !detailQ.data ? (
          <p className="py-8 text-center text-sm text-ink-secondary">Loading GRN...</p>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-canvas border border-line rounded-md p-3 text-xs">
              <div>
                <p className="text-ink-muted">Supplier</p>
                <p className="font-semibold text-ink">{detailQ.data.goodsReceipt.supplierName}</p>
              </div>
              <div>
                <p className="text-ink-muted">Warehouse</p>
                <p className="font-semibold text-ink">{detailQ.data.goodsReceipt.warehouseName}</p>
              </div>
              <div>
                <p className="text-ink-muted">PO Ref</p>
                <p className="font-mono font-medium">{detailQ.data.goodsReceipt.poNumber || 'Direct'}</p>
              </div>
              <div>
                <p className="text-ink-muted">Linked Bill</p>
                <p className="font-mono font-medium">
                  {detailQ.data.linkedBill ? detailQ.data.linkedBill.purchaseNumber : 'Not billed yet'}
                </p>
              </div>
            </div>

            <div className="border border-line rounded-md overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-canvas text-xs text-ink-secondary uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 text-right">Received</th>
                    <th className="px-3 py-2 text-right">Damaged</th>
                    <th className="px-3 py-2 text-right">Unit Cost</th>
                    <th className="px-3 py-2 text-left">Batch</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {detailQ.data.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2">{it.productName}</td>
                      <td className="px-3 py-2 text-right font-mono">{it.receivedQuantity}</td>
                      <td className="px-3 py-2 text-right font-mono text-status-danger">{it.damagedQuantity}</td>
                      <td className="px-3 py-2 text-right">{formatCurrency(it.unitCost, currency)}</td>
                      <td className="px-3 py-2 font-mono text-xs">{it.batchNumber || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canManage && !detailQ.data.linkedBill && (
              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={() => createBillMutation.mutate(detailQ.data!.goodsReceipt.id)}
                  isLoading={createBillMutation.isPending}
                >
                  <FileText className="w-3.5 h-3.5 mr-1" />
                  Create Supplier Purchase Bill
                </Button>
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
