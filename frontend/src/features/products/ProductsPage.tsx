import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Edit2, Eye, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { QuickAddProductModal } from '../../components/quick-add';
import { Button } from '../../components/ui/Button';
import { PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { ConfirmDialog } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Category, PaginatedData, Product } from '../../types/api';
import { formatCurrency, formatNumber, formatSellingPrice } from '../../utils/format';

export function ProductsPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [categoryId, setCategoryId] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [archiving, setArchiving] = useState<Product | null>(null);

  const productsQ = useQuery({
    queryKey: ['products', activeOrg?.organizationId, page, search, status, categoryId, lowStockOnly, sortBy, sortOrder],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
        status,
        sortBy,
        sortOrder,
      });
      if (search) params.set('search', search);
      if (categoryId) params.set('categoryId', categoryId);
      if (lowStockOnly) params.set('lowStockOnly', 'true');
      return apiClient.get<PaginatedData<Product>>(`/products?${params.toString()}`);
    },
  });

  const categoriesQ = useQuery({
    queryKey: ['categories', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Category[]>('/categories'),
  });

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setModalOpen(true);
  };

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/products/${id}`),
    onSuccess: () => {
      syncEntity(qc, 'products', { businessId: activeOrg?.organizationId });
      showToast('success', 'Product archived');
      setArchiving(null);
    },
    onError: (err) => {
      showToast('error', 'Archive failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const handleSort = (key: string) => {
    if (sortBy === key) {
      setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortOrder('asc');
    }
  };

  const canViewCosts =
    Boolean(activeOrg?.isOwner) ||
    hasPermission('purchases:manage') ||
    hasPermission('reports:view');

  const columns: ColumnDef<Product>[] = [
    {
      key: 'name',
      header: 'Product',
      sortable: true,
      render: (p) => (
        <div>
          <Link to={`/inventory/products/${p.id}`} className="font-medium text-brand hover:underline">
            {p.name}
          </Link>
          <p className="text-xs text-ink-secondary">
            SKU: {p.sku}
            {p.categoryName ? ` · ${p.categoryName}` : ''}
            {p.preferredSupplierName ? ` · ${p.preferredSupplierName}` : ''}
          </p>
        </div>
      ),
    },
    ...(canViewCosts
      ? [
          {
            key: 'purchasePrice',
            header: 'Purchase',
            align: 'right' as const,
            render: (p: Product) =>
              p.purchasePrice !== null && p.purchasePrice !== undefined
                ? formatCurrency(p.purchasePrice, currency)
                : '-',
          },
        ]
      : []),
    {
      key: 'sellingPrice',
      header: 'Selling',
      align: 'right',
      sortable: true,
      render: (p) => (
        <span
          className={
            p.sellingPrice !== null && p.sellingPrice !== ''
              ? 'text-ink'
              : 'text-xs italic text-ink-muted'
          }
        >
          {formatSellingPrice(p.sellingPrice, currency)}
        </span>
      ),
    },
    {
      key: 'taxRate',
      header: 'Tax',
      align: 'right',
      render: (p) => (p.isTaxExempt ? 'Exempt' : `${formatNumber(p.taxRate)}%`),
    },
    {
      key: 'currentStock',
      header: 'Stock',
      align: 'right',
      render: (p) => {
        const low = Number(p.currentStock) <= Number(p.minStockLevel);
        return (
          <div className="flex items-center justify-end gap-1.5">
            <span className={`font-medium ${low ? 'text-status-warningText' : 'text-ink'}`}>
              {formatNumber(p.currentStock)} {p.unitShortName}
            </span>
            {low && <StatusBadge status="low_stock" />}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (p) => <StatusBadge status={p.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (p) => (
        <div className="flex items-center justify-end gap-1">
          <Link
            to={`/inventory/products/${p.id}`}
            className="p-1.5 rounded text-ink-secondary hover:bg-surface-bg hover:text-ink"
            title="View product details"
          >
            <Eye className="h-4 w-4" />
          </Link>
          {hasPermission('products:update') && (
            <>
              <button
                type="button"
                onClick={() => openEdit(p)}
                className="p-1.5 rounded text-ink-secondary hover:bg-surface-bg hover:text-ink"
                title="Edit product"
              >
                <Edit2 className="h-4 w-4" />
              </button>
              {p.status === 'active' && (
                <button
                  type="button"
                  onClick={() => setArchiving(p)}
                  className="p-1.5 rounded text-ink-secondary hover:bg-status-errorBg hover:text-status-errorText"
                  title="Archive product"
                >
                  <Archive className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Products"
        subtitle="Manage your item catalog, pricing, GST rates, and reorder levels"
        actions={
          hasPermission('products:create') && (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add Product
            </Button>
          )
        }
      />

      <DataTable
        columns={columns}
        data={productsQ.data?.items ?? []}
        rowKey={(p) => p.id}
        isLoading={productsQ.isLoading}
        error={productsQ.isError ? 'Failed to load products' : null}
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Search by name, SKU, or barcode..."
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortChange={handleSort}
        pagination={productsQ.data?.pagination}
        onPageChange={setPage}
        filters={
          <>
            <div className="w-44">
              <Select
                size="sm"
                aria-label="Filter by category"
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Categories</option>
                {categoriesQ.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-32">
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
                <option value="active">Active</option>
                <option value="archived">Archived</option>
                <option value="all">All</option>
              </Select>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer px-2">
              <input
                type="checkbox"
                checked={lowStockOnly}
                onChange={(e) => {
                  setLowStockOnly(e.target.checked);
                  setPage(1);
                }}
                className="h-3.5 w-3.5 rounded border-line-strong"
              />
              Low stock only
            </label>
          </>
        }
      />

      <QuickAddProductModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editing={editing}
      />

      <ConfirmDialog
        open={Boolean(archiving)}
        onClose={() => setArchiving(null)}
        onConfirm={() => archiving && archiveMutation.mutate(archiving.id)}
        title="Archive Product"
        message={`Archive "${archiving?.name}"? Historical invoices and stock movements will remain intact.`}
        confirmLabel="Archive"
        isLoading={archiveMutation.isPending}
      />
    </div>
  );
}
