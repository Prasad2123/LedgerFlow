import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginatedData } from '../../types/api';
import { formatCurrency, formatNumber } from '../../utils/format';

interface InventoryRow {
  productId: string;
  name: string;
  sku: string;
  categoryName: string | null;
  unitShortName: string;
  purchasePrice: string;
  minStockLevel: string;
  currentStock: string;
  stockValue: string;
  isLowStock: boolean;
}

export function StockOverviewPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [adjustItem, setAdjustItem] = useState<InventoryRow | null>(null);
  const [adjType, setAdjType] = useState<'positive' | 'negative'>('positive');
  const [adjQty, setAdjQty] = useState('1');
  const [adjRemarks, setAdjRemarks] = useState('');

  const inventoryQ = useQuery({
    queryKey: ['inventory-overview', activeOrg?.organizationId, page, search, lowStockOnly],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (search) params.set('search', search);
      if (lowStockOnly) params.set('lowStockOnly', 'true');
      return apiClient.get<PaginatedData<InventoryRow>>(`/inventory?${params.toString()}`);
    },
  });

  const adjustMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/inventory/adjustments', {
        productId: adjustItem?.productId,
        adjustmentType: adjType,
        quantity: Number(adjQty),
        remarks: adjRemarks,
      }),
    onSuccess: () => {
      syncEntity(qc, 'inventories', { businessId: activeOrg?.organizationId });
      showToast('success', 'Stock updated');
      setAdjustItem(null);
      setAdjRemarks('');
    },
    onError: (err) => {
      showToast('error', 'Adjustment failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const columns: ColumnDef<InventoryRow>[] = [
    {
      key: 'name',
      header: 'Product',
      render: (r) => (
        <div>
          <Link to={`/inventory/products/${r.productId}`} className="font-medium text-brand hover:underline">
            {r.name}
          </Link>
          <p className="text-xs text-ink-secondary">
            {r.sku}
            {r.categoryName ? ` · ${r.categoryName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'currentStock',
      header: 'Available Stock',
      align: 'right',
      render: (r) => (
        <span className="font-medium">
          {formatNumber(r.currentStock)} {r.unitShortName}
        </span>
      ),
    },
    {
      key: 'minStockLevel',
      header: 'Reorder Level',
      align: 'right',
      render: (r) => `${formatNumber(r.minStockLevel)} ${r.unitShortName}`,
    },
    {
      key: 'stockValue',
      header: 'Stock Value',
      align: 'right',
      render: (r) => formatCurrency(r.stockValue, currency),
    },
    {
      key: 'status',
      header: 'Alert',
      render: (r) => (r.isLowStock ? <StatusBadge status="low_stock" /> : <StatusBadge status="active" />),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) =>
        hasPermission('inventory:adjust') ? (
          <Button size="sm" variant="secondary" onClick={() => setAdjustItem(r)}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Adjust
          </Button>
        ) : null,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Stock Overview"
        subtitle="Real-time inventory balances and reorder alerts"
      />

      <DataTable
        columns={columns}
        data={inventoryQ.data?.items ?? []}
        rowKey={(r) => r.productId}
        isLoading={inventoryQ.isLoading}
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Search products..."
        pagination={inventoryQ.data?.pagination}
        onPageChange={setPage}
        filters={
          <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => {
                setLowStockOnly(e.target.checked);
                setPage(1);
              }}
            />
            Low stock only
          </label>
        }
      />

      <Modal
        open={Boolean(adjustItem)}
        onClose={() => setAdjustItem(null)}
        title={`Adjust Stock: ${adjustItem?.name ?? ''}`}
      >
        <div className="space-y-4">
          <Select
            label="Adjustment Type"
            value={adjType}
            onChange={(e) => setAdjType(e.target.value as 'positive' | 'negative')}
          >
            <option value="positive">Positive Adjustment (Add)</option>
            <option value="negative">Negative Adjustment (Remove)</option>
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
            label="Remarks"
            value={adjRemarks}
            onChange={(e) => setAdjRemarks(e.target.value)}
            placeholder="Reason for adjustment"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAdjustItem(null)}>
              Cancel
            </Button>
            <Button onClick={() => adjustMutation.mutate()} isLoading={adjustMutation.isPending}>
              Confirm Adjustment
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
