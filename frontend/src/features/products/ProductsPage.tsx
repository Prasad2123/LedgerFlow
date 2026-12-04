import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Edit2, Eye, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { ConfirmDialog, Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Category, PaginatedData, Product, Unit } from '../../types/api';
import { formatCurrency, formatNumber } from '../../utils/format';

const productSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required'),
  sku: z.string().trim().min(1, 'SKU is required'),
  barcode: z.string().trim().optional(),
  hsnSac: z.string().trim().optional(),
  description: z.string().trim().optional(),
  categoryId: z.string().optional(),
  unitId: z.string().uuid('Select a unit'),
  purchasePrice: z.coerce.number().min(0, 'Must be >= 0'),
  sellingPrice: z.coerce.number().min(0, 'Must be >= 0'),
  taxRate: z.coerce.number().min(0).max(100),
  isTaxExempt: z.boolean().default(false),
  trackBatches: z.boolean().default(false),
  openingStock: z.coerce.number().min(0).default(0),
  minStockLevel: z.coerce.number().min(0).default(0),
});

type ProductForm = z.infer<typeof productSchema>;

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

  const unitsQ = useQuery({
    queryKey: ['units', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Unit[]>('/units'),
  });

  const form = useForm<ProductForm>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      taxRate: 18,
      isTaxExempt: false,
      trackBatches: false,
      openingStock: 0,
      minStockLevel: 5,
    },
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({
      name: '',
      sku: '',
      barcode: '',
      hsnSac: '',
      description: '',
      categoryId: '',
      unitId: unitsQ.data?.[0]?.id ?? '',
      purchasePrice: 0,
      sellingPrice: 0,
      taxRate: 18,
      isTaxExempt: false,
      trackBatches: false,
      openingStock: 0,
      minStockLevel: 5,
    });
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    form.reset({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode || '',
      hsnSac: p.hsnSac || '',
      description: p.description || '',
      categoryId: p.categoryId || '',
      unitId: p.unitId,
      purchasePrice: Number(p.purchasePrice),
      sellingPrice: Number(p.sellingPrice),
      taxRate: Number(p.taxRate),
      isTaxExempt: p.isTaxExempt,
      trackBatches: Boolean(p.trackBatches),
      openingStock: Number(p.openingStock),
      minStockLevel: Number(p.minStockLevel),
    });
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async (values: ProductForm) => {
      const payload = {
        ...values,
        categoryId: values.categoryId || null,
        barcode: values.barcode || null,
        hsnSac: values.hsnSac || null,
        description: values.description || null,
      };
      if (editing) {
        const { openingStock: _omit, ...rest } = payload;
        return apiClient.put(`/products/${editing.id}`, rest);
      }
      return apiClient.post('/products', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      showToast('success', editing ? 'Product updated' : 'Product created');
      setModalOpen(false);
    },
    onError: (err) => {
      showToast('error', 'Save failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/products/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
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
                : '—',
          },
        ]
      : []),
    {
      key: 'sellingPrice',
      header: 'Selling',
      align: 'right',
      sortable: true,
      render: (p) => formatCurrency(p.sellingPrice, currency),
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Product' : 'Add New Product'}
        maxWidth="max-w-2xl"
      >
        <form
          onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))}
          className="space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Product Name"
              required
              error={form.formState.errors.name?.message}
              {...form.register('name')}
            />
            <Input
              label="SKU"
              required
              error={form.formState.errors.sku?.message}
              {...form.register('sku')}
            />
            <Input label="Barcode" {...form.register('barcode')} />
            <Input label="HSN / SAC Code" placeholder="e.g. 8481" {...form.register('hsnSac')} />
            <Select label="Category" {...form.register('categoryId')}>
              <option value="">Uncategorized</option>
              {categoriesQ.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Select
              label="Unit"
              required
              error={form.formState.errors.unitId?.message}
              {...form.register('unitId')}
            >
              <option value="">Select unit</option>
              {unitsQ.data?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.shortName})
                </option>
              ))}
            </Select>
            <Input
              label="Purchase Price"
              type="number"
              step="0.01"
              required
              error={form.formState.errors.purchasePrice?.message}
              {...form.register('purchasePrice')}
            />
            <Input
              label="Selling Price"
              type="number"
              step="0.01"
              required
              error={form.formState.errors.sellingPrice?.message}
              {...form.register('sellingPrice')}
            />
            <Input
              label="Tax Rate (%)"
              type="number"
              step="0.01"
              disabled={form.watch('isTaxExempt')}
              error={form.formState.errors.taxRate?.message}
              {...form.register('taxRate')}
            />
            {!editing && (
              <Input
                label="Opening Stock"
                type="number"
                step="0.01"
                error={form.formState.errors.openingStock?.message}
                {...form.register('openingStock')}
              />
            )}
            <Input
              label="Minimum Stock Level"
              type="number"
              step="0.01"
              error={form.formState.errors.minStockLevel?.message}
              {...form.register('minStockLevel')}
            />
          </div>

          <div className="flex flex-wrap gap-5">
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input type="checkbox" {...form.register('isTaxExempt')} />
              <span>Tax-exempt item (0% GST)</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input type="checkbox" {...form.register('trackBatches')} />
              <span>Enable batch &amp; expiry tracking</span>
            </label>
          </div>

          <Textarea label="Description" {...form.register('description')} />

          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editing ? 'Save Changes' : 'Create Product'}
            </Button>
          </div>
        </form>
      </Modal>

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
