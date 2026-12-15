import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Barcode, Plus, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { QuickAddWarehouseModal } from '../../components/quick-add';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginatedData, Product, ProductBatch, ProductVariant, Warehouse } from '../../types/api';
import { formatCurrency, formatDate, formatNumber, formatSellingPrice } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

interface WarehouseStockRow {
  id: string;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  variantId: string | null;
  variantName: string | null;
  quantity: string;
  inTransitQuantity: string;
  avgCost: string;
}

interface ProductDetail extends Product {
  variants?: Array<{
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    attributes: Record<string, string>;
    purchasePrice: string;
    sellingPrice: string;
    status: string;
  }>;
  warehouseStock?: WarehouseStockRow[];
}

interface StockMovementRow {
  id: string;
  warehouseName?: string;
  movementType: string;
  quantityChange: string;
  previousBalance: string;
  newBalance: string;
  referenceNumber: string | null;
  remarks: string | null;
  createdByName: string;
  createdAt: string;
}

export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [tab, setTab] = useState<'overview' | 'variants' | 'batches'>('overview');
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjWhId, setAdjWhId] = useState('');
  const [adjType, setAdjType] = useState<'positive' | 'negative'>('positive');
  const [adjQty, setAdjQty] = useState('1');
  const [adjRemarks, setAdjRemarks] = useState('');
  const [whQuickOpen, setWhQuickOpen] = useState(false);
  const [whInitialName, setWhInitialName] = useState('');
  const [extraWarehouses, setExtraWarehouses] = useState<Warehouse[]>([]);

  const [varOpen, setVarOpen] = useState(false);
  const [varName, setVarName] = useState('');
  const [varSku, setVarSku] = useState('');
  const [varBarcode, setVarBarcode] = useState('');
  const [varCost, setVarCost] = useState('');
  const [varPrice, setVarPrice] = useState('');
  const [varStock, setVarStock] = useState('0');

  const productQ = useQuery({
    queryKey: ['product', id],
    queryFn: () => apiClient.get<ProductDetail>(`/products/${id}`),
    enabled: Boolean(id),
  });

  const variantsQ = useQuery({
    queryKey: ['product-variants', id],
    queryFn: () => apiClient.get<ProductVariant[]>(`/products/${id}/variants`),
    enabled: Boolean(id),
  });

  const batchesQ = useQuery({
    queryKey: ['product-batches', id],
    queryFn: () =>
      apiClient.get<PaginatedData<ProductBatch>>(
        `/inventory/batches?productId=${id}&includeEmpty=true&limit=50`,
      ),
    enabled: Boolean(id),
  });

  const warehousesQ = useQuery({
    queryKey: ['warehouses-select', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
  });

  const movementsQ = useQuery({
    queryKey: ['product-movements', id],
    queryFn: () =>
      apiClient.get<PaginatedData<StockMovementRow>>(`/inventory/movements?productId=${id}&limit=50`),
    enabled: Boolean(id),
  });

  const adjustMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/inventory/adjustments', {
        productId: id,
        warehouseId: adjWhId || undefined,
        adjustmentType: adjType,
        quantity: Number(adjQty),
        remarks: adjRemarks,
      }),
    onSuccess: () => {
      syncEntity(qc, 'inventories', { businessId: activeOrg?.organizationId });
      qc.invalidateQueries({ queryKey: ['product', id] });
      qc.invalidateQueries({ queryKey: ['product-movements', id] });
      showToast('success', 'Stock adjusted');
      setAdjOpen(false);
      setAdjRemarks('');
    },
    onError: (err) => {
      showToast('error', 'Adjustment failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const generateBarcodeMutation = useMutation({
    mutationFn: () => apiClient.post(`/products/${id}/generate-barcode`, {}),
    onSuccess: () => {
      syncEntity(qc, 'products', { businessId: activeOrg?.organizationId });
      qc.invalidateQueries({ queryKey: ['product', id] });
      showToast('success', 'EAN-13 barcode generated');
    },
    onError: (err) => {
      showToast('error', 'Failed to generate barcode', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const createVariantMutation = useMutation({
    mutationFn: () =>
      apiClient.post(`/products/${id}/variants`, {
        variantName: varName,
        sku: varSku,
        barcode: varBarcode || null,
        purchasePrice: varCost ? Number(varCost) : undefined,
        sellingPrice: varPrice ? Number(varPrice) : undefined,
        openingStock: Number(varStock || 0),
      }),
    onSuccess: () => {
      syncEntity(qc, 'products', { businessId: activeOrg?.organizationId });
      qc.invalidateQueries({ queryKey: ['product', id] });
      qc.invalidateQueries({ queryKey: ['product-variants', id] });
      showToast('success', 'Product variant added');
      setVarOpen(false);
      setVarName('');
      setVarSku('');
      setVarBarcode('');
      setVarStock('0');
    },
    onError: (err) => {
      showToast('error', 'Failed to add variant', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const p = productQ.data;

  const columns: ColumnDef<StockMovementRow>[] = [
    { key: 'createdAt', header: 'Date', render: (m) => formatDate(m.createdAt) },
    { key: 'warehouseName', header: 'Warehouse', render: (m) => m.warehouseName || 'Main' },
    { key: 'movementType', header: 'Type', render: (m) => <StatusBadge status={m.movementType} /> },
    {
      key: 'quantityChange',
      header: 'Change',
      align: 'right',
      render: (m) => (
        <span
          className={
            Number(m.quantityChange) >= 0
              ? 'text-status-successText font-medium'
              : 'text-status-errorText font-medium'
          }
        >
          {Number(m.quantityChange) >= 0 ? '+' : ''}
          {formatNumber(m.quantityChange)}
        </span>
      ),
    },
    { key: 'previousBalance', header: 'Prev', align: 'right', render: (m) => formatNumber(m.previousBalance) },
    { key: 'newBalance', header: 'New Balance', align: 'right', render: (m) => formatNumber(m.newBalance) },
    { key: 'referenceNumber', header: 'Reference', render: (m) => m.referenceNumber || '-' },
    { key: 'remarks', header: 'Remarks', render: (m) => m.remarks || '-' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-xs text-ink-secondary">
        <Link to="/inventory/products" className="inline-flex items-center gap-1 hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Products
        </Link>
      </div>

      <PageHeader
        title={p?.name || 'Product Details'}
        subtitle={
          p
            ? `SKU: ${p.sku}${p.barcode ? ` • Barcode: ${p.barcode}` : ''}${p.hsnSac ? ` • HSN: ${p.hsnSac}` : ''}`
            : undefined
        }
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {hasPermission('products:update') && (
              <Button
                variant="secondary"
                onClick={() => generateBarcodeMutation.mutate()}
                isLoading={generateBarcodeMutation.isPending}
              >
                <Barcode className="h-4 w-4" />
                {p?.barcode ? 'Regenerate Barcode' : 'Generate Barcode'}
              </Button>
            )}
            {hasPermission('products:update') && (
              <Button variant="secondary" onClick={() => setVarOpen(true)}>
                <Plus className="h-4 w-4" />
                Add Variant
              </Button>
            )}
            {hasPermission('inventory:adjust') && (
              <Button onClick={() => setAdjOpen(true)}>
                <SlidersHorizontal className="h-4 w-4" />
                Adjust Stock
              </Button>
            )}
          </div>
        }
      />

      {p && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Card className="p-4">
            <p className="text-xs text-ink-secondary">Total Stock (All Warehouses)</p>
            <p className="text-xl font-semibold text-ink mt-1">
              {formatNumber(p.currentStock)} {p.unitShortName}
            </p>
            <p className="text-xs text-ink-muted mt-1">Min level: {formatNumber(p.minStockLevel)}</p>
          </Card>
          {p.purchasePrice !== null && p.purchasePrice !== undefined && (
            <Card className="p-4">
              <p className="text-xs text-ink-secondary">Purchase Price</p>
              <p className="text-xl font-semibold text-ink mt-1">
                {formatCurrency(p.purchasePrice, currency)}
              </p>
            </Card>
          )}
          <Card className="p-4">
            <p className="text-xs text-ink-secondary">Selling Price</p>
            <p className="text-xl font-semibold text-ink mt-1">
              {formatSellingPrice(p.sellingPrice, currency)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-ink-secondary">GST Rate</p>
            <p className="text-xl font-semibold text-ink mt-1">
              {p.isTaxExempt ? 'Exempt' : `${formatNumber(p.taxRate)}%`}
            </p>
          </Card>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-line pb-2">
        {[
          { key: 'overview', label: 'Warehouses & Movements' },
          { key: 'variants', label: `Variants (${variantsQ.data?.length ?? 0})` },
          { key: 'batches', label: `Batches & Expiry (${batchesQ.data?.items.length ?? 0})` },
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

      {tab === 'overview' && (
        <div className="space-y-5">
          {p?.warehouseStock && p.warehouseStock.length > 0 && (
            <Card className="p-4">
              <h2 className="text-sm font-semibold text-ink mb-3">Stock by Warehouse</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-line text-ink-secondary uppercase">
                    <tr>
                      <th className="py-2 pr-3">Warehouse</th>
                      <th className="py-2 px-3">Variant</th>
                      <th className="py-2 px-3 text-right">On Hand</th>
                      <th className="py-2 px-3 text-right">In Transit</th>
                      {(hasPermission('purchases:manage') || hasPermission('reports:view')) && (
                        <th className="py-2 pl-3 text-right">Weighted Avg Cost</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {p.warehouseStock.map((ws) => (
                      <tr key={ws.id}>
                        <td className="py-2 pr-3 font-medium text-ink">
                          {ws.warehouseName} ({ws.warehouseCode})
                        </td>
                        <td className="py-2 px-3 text-ink-secondary">{ws.variantName || 'Base'}</td>
                        <td className="py-2 px-3 text-right font-semibold text-ink">
                          {formatNumber(ws.quantity)}
                        </td>
                        <td className="py-2 px-3 text-right text-ink-secondary">
                          {formatNumber(ws.inTransitQuantity)}
                        </td>
                        {(hasPermission('purchases:manage') || hasPermission('reports:view')) && (
                          <td className="py-2 pl-3 text-right text-ink">
                            {ws.avgCost !== null ? formatCurrency(ws.avgCost, currency) : '-'}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <div>
            <h2 className="text-sm font-semibold text-ink mb-3">Stock Movement History</h2>
            <DataTable
              columns={columns}
              data={movementsQ.data?.items ?? []}
              rowKey={(m) => m.id}
              isLoading={movementsQ.isLoading}
              emptyTitle="No stock movements recorded"
            />
          </div>
        </div>
      )}

      {tab === 'variants' && (
        <Card className="p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-ink">Product Variants</h2>
            {hasPermission('products:update') && (
              <Button size="sm" onClick={() => setVarOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                Add Variant
              </Button>
            )}
          </div>
          {(variantsQ.data ?? []).length === 0 ? (
            <p className="text-xs text-ink-secondary py-6 text-center">
              No variants added for this product.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-secondary uppercase">
                  <tr>
                    <th className="py-2 pr-3">Variant Name</th>
                    <th className="py-2 px-3">SKU</th>
                    <th className="py-2 px-3">Barcode</th>
                    <th className="py-2 px-3 text-right">Purchase Price</th>
                    <th className="py-2 px-3 text-right">Selling Price</th>
                    <th className="py-2 pl-3 text-right">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {variantsQ.data?.map((v) => (
                    <tr key={v.id}>
                      <td className="py-2 pr-3 font-medium text-ink">{v.variantName}</td>
                      <td className="py-2 px-3 text-ink-secondary">{v.sku}</td>
                      <td className="py-2 px-3 text-ink-secondary">{v.barcode || '-'}</td>
                      <td className="py-2 px-3 text-right">
                        {formatCurrency(v.purchasePrice, currency)}
                      </td>
                      <td className="py-2 px-3 text-right">
                        {formatSellingPrice(v.sellingPrice, currency)}
                      </td>
                      <td className="py-2 pl-3 text-right font-semibold">
                        {formatNumber(v.currentStock ?? 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'batches' && (
        <Card className="p-4">
          <h2 className="text-sm font-semibold text-ink mb-3">Tracked Batches &amp; Expiry</h2>
          {(batchesQ.data?.items ?? []).length === 0 ? (
            <p className="text-xs text-ink-secondary py-6 text-center">No batches recorded.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-secondary uppercase">
                  <tr>
                    <th className="py-2 pr-3">Batch #</th>
                    <th className="py-2 px-3">Warehouse</th>
                    <th className="py-2 px-3">Expiry Date</th>
                    <th className="py-2 px-3 text-right">Available Qty</th>
                    <th className="py-2 pl-3 text-right">Cost Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {batchesQ.data?.items.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2 pr-3 font-medium text-ink">{b.batchNumber}</td>
                      <td className="py-2 px-3 text-ink-secondary">{b.warehouseName}</td>
                      <td className="py-2 px-3">
                        {b.expiryDate ? (
                          <span className={b.isExpired ? 'text-status-errorText font-medium' : 'text-ink'}>
                            {formatDate(b.expiryDate)} {b.isExpired ? '(Expired)' : ''}
                          </span>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-semibold">
                        {formatNumber(b.quantityAvailable)}
                      </td>
                      <td className="py-2 pl-3 text-right">
                        {formatCurrency(b.costPrice, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <Modal open={adjOpen} onClose={() => setAdjOpen(false)} title="Adjust Stock">
        <div className="space-y-4">
          <Select
            label="Warehouse"
            value={adjWhId}
            onChange={(e) => setAdjWhId(e.target.value)}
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
                {w.name} ({w.code})
              </option>
            ))}
          </Select>
          <Select
            label="Adjustment Type"
            value={adjType}
            onChange={(e) => setAdjType(e.target.value as 'positive' | 'negative')}
          >
            <option value="positive">Positive Adjustment (Add Stock)</option>
            <option value="negative">Negative Adjustment (Deduct Stock)</option>
          </Select>
          <Input
            label="Quantity"
            type="number"
            min="0.01"
            step="0.01"
            value={adjQty}
            onChange={(e) => setAdjQty(e.target.value)}
            required
          />
          <Input
            label="Remarks / Reason"
            value={adjRemarks}
            onChange={(e) => setAdjRemarks(e.target.value)}
            placeholder="Physical stock verification"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAdjOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => adjustMutation.mutate()} isLoading={adjustMutation.isPending}>
              Save Adjustment
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={varOpen} onClose={() => setVarOpen(false)} title="Add Product Variant">
        <div className="space-y-4">
          <Input
            label="Variant Name"
            placeholder="e.g. Red / Large"
            value={varName}
            onChange={(e) => setVarName(e.target.value)}
            required
          />
          <Input
            label="Variant SKU"
            placeholder="e.g. SKU-RED-L"
            value={varSku}
            onChange={(e) => setVarSku(e.target.value)}
            required
          />
          <Input
            label="Barcode (Optional)"
            value={varBarcode}
            onChange={(e) => setVarBarcode(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Purchase Price"
              type="number"
              step="0.01"
              placeholder={p?.purchasePrice}
              value={varCost}
              onChange={(e) => setVarCost(e.target.value)}
            />
            <Input
              label="Selling Price (Optional)"
              type="number"
              step="0.01"
              placeholder={p?.sellingPrice || 'Leave blank to set during billing'}
              value={varPrice}
              onChange={(e) => setVarPrice(e.target.value)}
            />
          </div>
          <Input
            label="Opening Stock"
            type="number"
            min="0"
            step="0.01"
            value={varStock}
            onChange={(e) => setVarStock(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setVarOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => createVariantMutation.mutate()}
              isLoading={createVariantMutation.isPending}
              disabled={!varName.trim() || !varSku.trim()}
            >
              Create Variant
            </Button>
          </div>
        </div>
      </Modal>

      <QuickAddWarehouseModal
        open={whQuickOpen}
        onClose={() => setWhQuickOpen(false)}
        initialName={whInitialName}
        onCreated={(wh) => {
          setExtraWarehouses((p) => [...p, wh]);
          setAdjWhId(wh.id);
        }}
      />
    </div>
  );
}
