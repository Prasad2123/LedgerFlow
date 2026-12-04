import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { apiClient } from '../../services/apiClient';
import type { PaginatedData, Purchase } from '../../types/api';
import { formatCurrency, formatDate } from '../../utils/format';

export function PurchasesListPage() {
  const { activeOrg, hasPermission } = useAuth();
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');

  const purchasesQ = useQuery({
    queryKey: ['purchases', activeOrg?.organizationId, page, search, status],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '15', status });
      if (search) params.set('search', search);
      return apiClient.get<PaginatedData<Purchase>>(`/purchases?${params.toString()}`);
    },
  });

  const columns: ColumnDef<Purchase>[] = [
    {
      key: 'purchaseNumber',
      header: 'Purchase #',
      render: (p) => (
        <Link to={`/purchases/${p.id}`} className="font-medium text-brand hover:underline">
          {p.purchaseNumber}
        </Link>
      ),
    },
    { key: 'purchaseDate', header: 'Date', render: (p) => formatDate(p.purchaseDate) },
    { key: 'supplierNameSnapshot', header: 'Supplier', render: (p) => p.supplierNameSnapshot },
    { key: 'supplierInvoiceNumber', header: 'Bill Ref', render: (p) => p.supplierInvoiceNumber || '—' },
    {
      key: 'grandTotal',
      header: 'Total',
      align: 'right',
      render: (p) => formatCurrency(p.grandTotal, currency),
    },
    {
      key: 'balanceDue',
      header: 'Balance Due',
      align: 'right',
      render: (p) => formatCurrency(p.balanceDue, currency),
    },
    { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
  ];

  return (
    <div>
      <PageHeader
        title="Purchases"
        subtitle="Track supplier bills, goods receipts, and vendor payments"
        actions={
          hasPermission('purchases:manage') && (
            <Link to="/purchases/new">
              <Button>
                <Plus className="h-4 w-4" />
                New Purchase
              </Button>
            </Link>
          )
        }
      />

      <DataTable
        columns={columns}
        data={purchasesQ.data?.items ?? []}
        rowKey={(p) => p.id}
        isLoading={purchasesQ.isLoading}
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Search purchase #, supplier, or bill ref..."
        pagination={purchasesQ.data?.pagination}
        onPageChange={setPage}
        filters={
          <div className="w-40">
            <Select
              size="sm"
              searchable={false}
              aria-label="Filter by status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="received">Received</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="paid">Paid</option>
            </Select>
          </div>
        }
      />
    </div>
  );
}
