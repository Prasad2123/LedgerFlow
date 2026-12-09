import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Plus } from 'lucide-react';
import { useState } from 'react';
import { QuickAddProductModal, QuickAddWarehouseModal } from '../../components/quick-add';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginatedData, ProductBatch, Product, Warehouse } from '../../types/api';
import { formatCurrency, formatDate } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

export function BatchesPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const canAdjust = hasPermission('inventory:adjust');
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [filterMode, setFilterMode] = useState<'all' | 'near45' | 'expired'>('all');
  const [warehouseId, setWarehouseId] = useState('');
  const [includeEmpty, setIncludeEmpty] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [prodQuickOpen, setProdQuickOpen] = useState(false);
  const [prodInitialName, setProdInitialName] = useState('');
  const [whQuickOpen, setWhQuickOpen] = useState(false);
  const [whInitialName, setWhInitialName] = useState('');
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);
  const [extraWarehouses, setExtraWarehouses] = useState<Warehouse[]>([]);
  const [form, setForm] = useState({
    productId: '',
    warehouseId: '',
    batchNumber: '',
    manufacturingDate: '',
    expiryDate: '',
    costPrice: '',
    quantity: '1',
  });

  const queryParams = new URLSearchParams({
    page: String(page),
    limit: '20',
    includeEmpty: String(includeEmpty),
  });
  if (warehouseId) queryParams.set('warehouseId', warehouseId);
  if (filterMode === 'near45') queryParams.set('nearExpiryDays', '45');
  if (filterMode === 'expired') queryParams.set('expiredOnly', 'true');

  const batchesQ = useQuery({
    queryKey: ['batches', queryParams.toString()],
    queryFn: () => apiClient.get<PaginatedData<ProductBatch>>(`/inventory/batches?${queryParams.toString()}`),
  });

  const warehousesQ = useQuery({
    queryKey: ['warehouses-active'],
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
  });

  const productsQ = useQuery({
    queryKey: ['products-lookup-batches'],
    enabled: createOpen,
    queryFn: () => apiClient.get<PaginatedData<Product>>('/products?limit=200&status=active'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/inventory/batches', {
        productId: form.productId,
        warehouseId: form.warehouseId || undefined,
        batchNumber: form.batchNumber,
        manufacturingDate: form.manufacturingDate || null,
        expiryDate: form.expiryDate || null,
        costPrice: form.costPrice ? Number(form.costPrice) : undefined,
        quantity: Number(form.quantity),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['batches'] });
      qc.invalidateQueries({ queryKey: ['products'] });
      setCreateOpen(false);
      setForm({
        productId: '',
        warehouseId: '',
        batchNumber: '',
        manufacturingDate: '',
        expiryDate: '',
        costPrice: '',
        quantity: '1',
      });
      showToast('success', 'Batch recorded');
    },
    onError: (err) => {
      showToast('error', 'Failed to add batch', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const columns: ColumnDef<ProductBatch>[] = [
    {
      key: 'batchNumber',
      header: 'Batch #',
      render: (b) => <span className="font-mono font-medium text-ink">{b.batchNumber}</span>,
    },
    {
      key: 'productName',
      header: 'Product',
      render: (b) => (
        <div>
          <p className="font-medium text-ink">{b.productName}</p>
          <p className="text-xs text-ink-muted font-mono">
            {b.sku}
            {b.variantName ? ` • ${b.variantName}` : ''}
          </p>
        </div>
      ),
    },
    { key: 'warehouseName', header: 'Warehouse', render: (b) => b.warehouseName || 'Default' },
    {
      key: 'expiryDate',
      header: 'Expiry Date',
      render: (b) => (
        <div className="flex items-center gap-2">
          <span>{b.expiryDate ? formatDate(b.expiryDate) : 'No Expiry'}</span>
          {b.isExpired && <Badge variant="danger">Expired</Badge>}
        </div>
      ),
    },
    { key: 'quantityAvailable', header: 'Available', align: 'right', render: (b) => <span className="font-semibold">{b.quantityAvailable}</span> },
    { key: 'costPrice', header: 'Unit Cost', align: 'right', render: (b) => formatCurrency(b.costPrice, currency) },
    { key: 'stockValue', header: 'Value', align: 'right', render: (b) => formatCurrency(b.stockValue ?? 0, currency) },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Batches & Expiry Management"
        subtitle="Track lot numbers, expiry dates, and stock available per batch across warehouses"
        actions={
          canAdjust ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />
              Add Batch Stock
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          {[
            { id: 'all', label: 'All Active Batches' },
            { id: 'near45', label: 'Expiring Soon (45d)' },
            { id: 'expired', label: 'Expired Only' },
          ].map((m) => (
            <Button
              key={m.id}
              size="sm"
              variant={filterMode === m.id ? 'primary' : 'secondary'}
              onClick={() => {
                setFilterMode(m.id as 'all' | 'near45' | 'expired');
                setPage(1);
              }}
            >
              <CalendarClock className="w-3.5 h-3.5 mr-1.5" />
              {m.label}
            </Button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-xs text-ink-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={includeEmpty}
            onChange={(e) => {
              setIncludeEmpty(e.target.checked);
              setPage(1);
            }}
          />
          Include Depleted Batches
        </label>
      </div>

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={batchesQ.data?.items ?? []}
          rowKey={(b) => b.id}
          isLoading={batchesQ.isLoading}
          pagination={batchesQ.data?.pagination}
          onPageChange={setPage}
          filters={
            <div className="w-52">
              <Select
                value={warehouseId}
                onChange={(e) => {
                  setWarehouseId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Warehouses</option>
                {(warehousesQ.data ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            </div>
          }
        />
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add Manual Batch Stock">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          <Select
            label="Product"
            required
            value={form.productId}
            onChange={(e) => setForm((p) => ({ ...p, productId: e.target.value }))}
            addNewLabel="Add New Product"
            onAddNew={
              hasPermission('products:create')
                ? (q) => {
                    setProdInitialName(q);
                    setProdQuickOpen(true);
                  }
                : undefined
            }
          >
            <option value="">Select product...</option>
            {mergeCreated(productsQ.data?.items, extraProducts).map((pr) => (
              <option key={pr.id} value={pr.id}>
                {pr.name} ({pr.sku})
              </option>
            ))}
          </Select>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Warehouse"
              value={form.warehouseId}
              onChange={(e) => setForm((p) => ({ ...p, warehouseId: e.target.value }))}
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
                  {w.name}
                </option>
              ))}
            </Select>
            <Input
              label="Batch Number"
              required
              value={form.batchNumber}
              onChange={(e) => setForm((p) => ({ ...p, batchNumber: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Manufacturing Date"
              type="date"
              value={form.manufacturingDate}
              onChange={(e) => setForm((p) => ({ ...p, manufacturingDate: e.target.value }))}
            />
            <Input
              label="Expiry Date"
              type="date"
              value={form.expiryDate}
              onChange={(e) => setForm((p) => ({ ...p, expiryDate: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Opening Qty"
              type="number"
              min="0"
              step="0.01"
              required
              value={form.quantity}
              onChange={(e) => setForm((p) => ({ ...p, quantity: e.target.value }))}
            />
            <Input
              label="Unit Cost Price"
              type="number"
              min="0"
              step="0.01"
              placeholder="Optional (defaults to product cost)"
              value={form.costPrice}
              onChange={(e) => setForm((p) => ({ ...p, costPrice: e.target.value }))}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Save Batch
            </Button>
          </div>
        </form>
      </Modal>

      <QuickAddProductModal
        open={prodQuickOpen}
        onClose={() => setProdQuickOpen(false)}
        initialName={prodInitialName}
        onCreated={(prod) => {
          setExtraProducts((p) => [...p, prod]);
          setForm((prev) => ({ ...prev, productId: prod.id }));
        }}
      />
      <QuickAddWarehouseModal
        open={whQuickOpen}
        onClose={() => setWhQuickOpen(false)}
        initialName={whInitialName}
        onCreated={(wh) => {
          setExtraWarehouses((p) => [...p, wh]);
          setForm((prev) => ({ ...prev, warehouseId: wh.id }));
        }}
      />
    </div>
  );
}
