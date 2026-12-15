import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { apiClient } from '../../services/apiClient';
import type { PaginatedData } from '../../types/api';
import { formatDate, formatNumber } from '../../utils/format';

interface MovementItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  warehouseName?: string;
  businessName?: string | null;
  movementType: string;
  quantityChange: string;
  previousBalance: string;
  newBalance: string;
  referenceNumber: string | null;
  remarks: string | null;
  createdByName: string;
  createdAt: string;
}

export function StockHistoryPage() {
  const { activeOrg } = useAuth();
  const [page, setPage] = useState(1);
  const [movementType, setMovementType] = useState('');

  const movementsQ = useQuery({
    queryKey: ['inventory-movements', activeOrg?.organizationId, page, movementType],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '25' });
      if (movementType) params.set('movementType', movementType);
      return apiClient.get<PaginatedData<MovementItem>>(`/inventory/movements?${params.toString()}`);
    },
  });

  const columns: ColumnDef<MovementItem>[] = [
    { key: 'createdAt', header: 'Date', render: (m) => formatDate(m.createdAt) },
    {
      key: 'productName',
      header: 'Product',
      render: (m) => (
        <Link to={`/inventory/products/${m.productId}`} className="font-medium text-brand hover:underline">
          {m.productName} <span className="text-xs text-ink-secondary">({m.sku})</span>
        </Link>
      ),
    },
    {
      key: 'warehouseName',
      header: 'Inventory / Business',
      render: (m) => (
        <div className="text-xs">
          <div className="font-medium text-ink">{m.warehouseName || 'Main Warehouse'}</div>
          {m.businessName && <div className="text-ink-muted">{m.businessName}</div>}
        </div>
      ),
    },
    { key: 'movementType', header: 'Movement', render: (m) => <StatusBadge status={m.movementType} /> },
    {
      key: 'quantityChange',
      header: 'Qty Change',
      align: 'right',
      render: (m) => (
        <span className={Number(m.quantityChange) >= 0 ? 'text-status-successText font-medium' : 'text-status-errorText font-medium'}>
          {Number(m.quantityChange) >= 0 ? '+' : ''}
          {formatNumber(m.quantityChange)}
        </span>
      ),
    },
    { key: 'previousBalance', header: 'Prev', align: 'right', render: (m) => formatNumber(m.previousBalance) },
    { key: 'newBalance', header: 'Balance', align: 'right', render: (m) => formatNumber(m.newBalance) },
    { key: 'referenceNumber', header: 'Reference', render: (m) => m.referenceNumber || '-' },
    { key: 'remarks', header: 'Remarks', render: (m) => m.remarks || '-' },
    { key: 'createdByName', header: 'User', render: (m) => m.createdByName },
  ];

  return (
    <div>
      <PageHeader
        title="Stock Movement Ledger"
        subtitle="Immutable audit trail of every stock change across your business"
      />
      <DataTable
        columns={columns}
        data={movementsQ.data?.items ?? []}
        rowKey={(m) => m.id}
        isLoading={movementsQ.isLoading}
        pagination={movementsQ.data?.pagination}
        onPageChange={setPage}
        filters={
          <div className="w-52">
            <Select
              size="sm"
              searchable={false}
              aria-label="Filter by movement type"
              value={movementType}
              onChange={(e) => {
                setMovementType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Movement Types</option>
              <option value="opening_stock">Opening Stock</option>
              <option value="purchase_received">Purchase Received</option>
              <option value="sales_dispatched">Sales Dispatched</option>
              <option value="positive_adjustment">Positive Adjustment</option>
              <option value="negative_adjustment">Negative Adjustment</option>
              <option value="sale_cancelled">Sale Cancelled</option>
            </Select>
          </div>
        }
      />
    </div>
  );
}
