import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Edit2, Eye, Plus, Warehouse as WarehouseIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Textarea } from '../../components/ui/Textarea';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginatedData } from '../../types/api';
import { formatCurrency } from '../../utils/format';

interface WarehouseRow {
  id: string;
  organizationId: string;
  ownerBusinessName?: string;
  name: string;
  code: string;
  address: string | null;
  contactPerson: string | null;
  contactNumber: string | null;
  isDefault: boolean;
  accessMode?: 'read_write' | 'sell_only' | 'read_only';
  isShared?: boolean;
  isActive: boolean;
  totalUnits: string;
  totalInTransit: string;
  totalValuation: string;
  skuCount: number;
}

interface OwnerPoolResponse {
  businesses: Array<{
    id: string;
    name: string;
    businessType: string;
    city: string | null;
    gstin: string | null;
  }>;
  inventories: Array<{
    id: string;
    organizationId: string;
    ownerBusinessName: string;
    name: string;
    code: string;
    address: string | null;
    links: Array<{
      id: string;
      businessId: string;
      businessName: string;
      inventoryId: string;
      isDefault: boolean;
      accessMode: 'read_write' | 'sell_only' | 'read_only';
    }>;
  }>;
}

interface WarehouseStockRow {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  variantName: string | null;
  unitShortName: string;
  quantity: string;
  inTransitQuantity: string;
  avgCost: string;
  valuation: string;
}

const emptyForm = {
  name: '',
  code: '',
  address: '',
  contactPerson: '',
  phone: '',
  isDefault: false,
};

export function WarehousesPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const canManage = hasPermission('warehouses:manage');
  const currency = activeOrg?.currency || 'INR';

  const [includeInactive, setIncludeInactive] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);

  const [stockModalWh, setStockModalWh] = useState<WarehouseRow | null>(null);
  const [stockSearch, setStockSearch] = useState('');
  const [stockPage, setStockPage] = useState(1);

  const whQ = useQuery({
    queryKey: ['warehouses', includeInactive],
    queryFn: () => apiClient.get<WarehouseRow[]>(`/warehouses?includeInactive=${includeInactive}`),
  });

  const ownerPoolQ = useQuery({
    queryKey: ['warehouses-owner-pool', activeOrg?.organizationId],
    enabled: Boolean(activeOrg?.isOwner && canManage),
    queryFn: () => apiClient.get<OwnerPoolResponse>('/warehouses/owner-pool'),
  });

  const linkMutation = useMutation({
    mutationFn: (payload: {
      warehouseId: string;
      targetBusinessId: string;
      isDefault?: boolean;
      accessMode?: 'read_write' | 'sell_only' | 'read_only';
    }) =>
      apiClient.post(`/warehouses/${payload.warehouseId}/links`, {
        targetBusinessId: payload.targetBusinessId,
        isDefault: payload.isDefault,
        accessMode: payload.accessMode,
      }),
    onSuccess: () => {
      syncEntity(qc, 'inventories', { businessId: activeOrg?.organizationId });
      showToast('success', 'Business inventory link updated');
    },
    onError: (err) => {
      showToast('error', 'Link update failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const unlinkMutation = useMutation({
    mutationFn: (payload: { warehouseId: string; targetBusinessId: string }) =>
      apiClient.delete(`/warehouses/${payload.warehouseId}/links/${payload.targetBusinessId}`),
    onSuccess: () => {
      syncEntity(qc, 'inventories', { businessId: activeOrg?.organizationId });
      showToast('success', 'Inventory unlinked from business');
    },
    onError: (err) => {
      showToast('error', 'Cannot unlink inventory', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const stockQ = useQuery({
    queryKey: ['warehouse-stock', stockModalWh?.id, stockPage, stockSearch],
    enabled: Boolean(stockModalWh?.id),
    queryFn: () =>
      apiClient.get<{ warehouse: WarehouseRow; stock: PaginatedData<WarehouseStockRow> }>(
        `/warehouses/${stockModalWh!.id}/stock?page=${stockPage}&limit=15&search=${encodeURIComponent(stockSearch)}`,
      ),
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      editingId
        ? apiClient.put(`/warehouses/${editingId}`, {
            ...form,
            address: form.address || null,
            contactPerson: form.contactPerson || null,
            phone: form.phone || null,
          })
        : apiClient.post('/warehouses', {
            ...form,
            address: form.address || null,
            contactPerson: form.contactPerson || null,
            phone: form.phone || null,
          }),
    onSuccess: () => {
      syncEntity(qc, 'warehouses', { businessId: activeOrg?.organizationId });
      setFormOpen(false);
      setEditingId(null);
      setForm(emptyForm);
      showToast('success', editingId ? 'Warehouse updated' : 'Warehouse created');
    },
    onError: (err) => {
      showToast('error', 'Save failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/warehouses/${id}`),
    onSuccess: () => {
      syncEntity(qc, 'warehouses', { businessId: activeOrg?.organizationId });
      showToast('success', 'Warehouse archived');
    },
    onError: (err) => {
      showToast('error', 'Cannot archive', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setFormOpen(true);
  };

  const openEdit = (w: WarehouseRow) => {
    setEditingId(w.id);
    setForm({
      name: w.name,
      code: w.code,
      address: w.address ?? '',
      contactPerson: w.contactPerson ?? '',
      phone: w.contactNumber ?? '',
      isDefault: w.isDefault,
    });
    setFormOpen(true);
  };

  const columns: ColumnDef<WarehouseRow>[] = [
    {
      key: 'name',
      header: 'Warehouse',
      render: (w) => (
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-ink">{w.name}</span>
            {w.isDefault && <Badge variant="info">Default</Badge>}
            {w.isShared && <Badge variant="neutral">Shared from {w.ownerBusinessName}</Badge>}
            {!w.isActive && <Badge variant="neutral">Archived</Badge>}
          </div>
          <p className="text-xs text-ink-muted font-mono">
            {w.code}
            {w.accessMode && w.accessMode !== 'read_write' ? ` | ${w.accessMode.replace('_', ' ')}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (w) => (
        <div className="text-xs">
          <p className="text-ink">{w.contactPerson || '-'}</p>
          <p className="text-ink-muted">{w.contactNumber || w.address || '-'}</p>
        </div>
      ),
    },
    { key: 'skuCount', header: 'SKUs', align: 'right', render: (w) => String(w.skuCount) },
    { key: 'totalUnits', header: 'On Hand', align: 'right', render: (w) => Number(w.totalUnits).toFixed(2) },
    { key: 'totalInTransit', header: 'In Transit', align: 'right', render: (w) => Number(w.totalInTransit).toFixed(2) },
    {
      key: 'totalValuation',
      header: 'Cost Valuation',
      align: 'right',
      render: (w) => <span className="font-semibold text-ink">{formatCurrency(w.totalValuation, currency)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (w) => (
        <div className="flex justify-end gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setStockModalWh(w);
              setStockPage(1);
              setStockSearch('');
            }}
          >
            <Eye className="w-3.5 h-3.5 mr-1" />
            Stock
          </Button>
          {canManage && (
            <>
              <Button size="sm" variant="ghost" onClick={() => openEdit(w)}>
                <Edit2 className="w-3.5 h-3.5" />
              </Button>
              {w.isActive && !w.isDefault && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => archiveMutation.mutate(w.id)}
                  disabled={archiveMutation.isPending}
                >
                  <Archive className="w-3.5 h-3.5 text-status-danger" />
                </Button>
              )}
            </>
          )}
        </div>
      ),
    },
  ];

  const stockColumns: ColumnDef<WarehouseStockRow>[] = [
    { key: 'sku', header: 'SKU', render: (s) => <span className="font-mono text-xs">{s.sku}</span> },
    {
      key: 'productName',
      header: 'Product',
      render: (s) => (
        <div>
          <span className="font-medium text-ink">{s.productName}</span>
          {s.variantName && <p className="text-xs text-ink-muted">Variant: {s.variantName}</p>}
        </div>
      ),
    },
    { key: 'quantity', header: 'On Hand', align: 'right', render: (s) => `${s.quantity} ${s.unitShortName}` },
    { key: 'inTransitQuantity', header: 'In Transit', align: 'right', render: (s) => s.inTransitQuantity },
    { key: 'avgCost', header: 'Avg Cost', align: 'right', render: (s) => formatCurrency(s.avgCost, currency) },
    { key: 'valuation', header: 'Valuation', align: 'right', render: (s) => <span className="font-semibold">{formatCurrency(s.valuation, currency)}</span> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Warehouses & Stock Locations"
        subtitle="Manage branches, godowns, default stock location, and warehouse-wise valuation"
        actions={
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              Show Archived
            </label>
            {canManage && (
              <Button onClick={openCreate}>
                <Plus className="w-4 h-4 mr-1.5" />
                Add Warehouse
              </Button>
            )}
          </div>
        }
      />

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={whQ.data ?? []}
          rowKey={(w) => w.id}
          isLoading={whQ.isLoading}
          emptyTitle="No warehouses configured"
          emptyMessage="Create your primary branch or warehouse to start multi-location inventory tracking."
        />
      </Card>

      {activeOrg?.isOwner && canManage && ownerPoolQ.data && ownerPoolQ.data.inventories.length > 0 && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Multi-Business Inventory Linking
              </h2>
              <p className="text-xs text-ink-secondary mt-0.5">
                Link any inventory warehouse across your businesses so multiple companies can draw and sell from the same stock pool atomically.
              </p>
            </div>
            <span className="text-xs font-mono text-ink-muted">
              {ownerPoolQ.data.businesses.length} Businesses | {ownerPoolQ.data.inventories.length} Inventories
            </span>
          </div>

          <div className="overflow-x-auto border border-line rounded-md">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-surface-subtle border-b border-line text-ink-secondary uppercase">
                <tr>
                  <th className="px-3 py-2.5 font-semibold min-w-[200px]">Inventory / Warehouse</th>
                  {ownerPoolQ.data.businesses.map((biz) => (
                    <th key={biz.id} className="px-3 py-2.5 font-semibold min-w-[160px]">
                      <div className="truncate">{biz.name}</div>
                      <div className="text-[10px] font-normal text-ink-muted lowercase">
                        {biz.businessType}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {ownerPoolQ.data.inventories.map((inv) => (
                  <tr key={inv.id} className="hover:bg-surface-subtle/40">
                    <td className="px-3 py-3 align-top">
                      <div className="font-medium text-ink">{inv.name}</div>
                      <div className="text-[11px] font-mono text-ink-muted">
                        {inv.code} | Owned by {inv.ownerBusinessName}
                      </div>
                    </td>
                    {ownerPoolQ.data.businesses.map((biz) => {
                      const link = inv.links.find((l) => l.businessId === biz.id);
                      return (
                        <td key={biz.id} className="px-3 py-3 align-top">
                          <div className="space-y-1.5">
                            <label className="inline-flex items-center gap-2 cursor-pointer text-ink font-medium">
                              <input
                                type="checkbox"
                                checked={Boolean(link)}
                                disabled={linkMutation.isPending || unlinkMutation.isPending}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    linkMutation.mutate({
                                      warehouseId: inv.id,
                                      targetBusinessId: biz.id,
                                      isDefault: false,
                                      accessMode: 'read_write',
                                    });
                                  } else {
                                    unlinkMutation.mutate({
                                      warehouseId: inv.id,
                                      targetBusinessId: biz.id,
                                    });
                                  }
                                }}
                              />
                              <span>{link ? 'Linked' : 'Link'}</span>
                            </label>
                            {link && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <select
                                  aria-label={`Access mode for ${inv.name} in ${biz.name}`}
                                  value={link.accessMode}
                                  disabled={linkMutation.isPending}
                                  onChange={(e) =>
                                    linkMutation.mutate({
                                      warehouseId: inv.id,
                                      targetBusinessId: biz.id,
                                      isDefault: link.isDefault,
                                      accessMode: e.target.value as 'read_write' | 'sell_only' | 'read_only',
                                    })
                                  }
                                  className="h-7 px-1.5 rounded border border-line bg-surface text-[11px] text-ink"
                                >
                                  <option value="read_write">Read &amp; Write</option>
                                  <option value="sell_only">Sell Only</option>
                                  <option value="read_only">Read Only</option>
                                </select>
                                {link.isDefault ? (
                                  <span className="px-1.5 py-0.5 rounded bg-brand-light text-brand font-medium text-[10px]">
                                    Default
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={linkMutation.isPending}
                                    onClick={() =>
                                      linkMutation.mutate({
                                        warehouseId: inv.id,
                                        targetBusinessId: biz.id,
                                        isDefault: true,
                                        accessMode: link.accessMode,
                                      })
                                    }
                                    className="text-[10px] text-brand hover:underline"
                                  >
                                    Make default
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Edit Warehouse' : 'Create Warehouse'}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Warehouse Name"
              required
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            />
            <Input
              label="Code"
              required
              placeholder="e.g. MAIN, MUM-01"
              value={form.code}
              onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Contact Person"
              value={form.contactPerson}
              onChange={(e) => setForm((p) => ({ ...p, contactPerson: e.target.value }))}
            />
            <Input
              label="Phone"
              value={form.phone}
              onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
            />
          </div>
          <Textarea
            label="Address"
            rows={2}
            value={form.address}
            onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
          />
          <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm((p) => ({ ...p, isDefault: e.target.checked }))}
            />
            Set as organization default warehouse
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editingId ? 'Update Warehouse' : 'Create Warehouse'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(stockModalWh)}
        onClose={() => setStockModalWh(null)}
        title={stockModalWh ? `${stockModalWh.name} - Warehouse Stock` : 'Warehouse Stock'}
        maxWidth="max-w-5xl"
      >
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-ink-secondary">
            <WarehouseIcon className="w-4 h-4 text-brand" />
            <span>
              Total On-Hand: <strong className="text-ink">{stockModalWh?.totalUnits}</strong> units • Valuation:{' '}
              <strong className="text-ink">{formatCurrency(stockModalWh?.totalValuation ?? 0, currency)}</strong>
            </span>
          </div>
          <DataTable
            columns={stockColumns}
            data={stockQ.data?.stock.items ?? []}
            rowKey={(r) => r.id}
            isLoading={stockQ.isLoading}
            search={stockSearch}
            onSearchChange={(v) => {
              setStockSearch(v);
              setStockPage(1);
            }}
            searchPlaceholder="Filter product or SKU..."
            pagination={stockQ.data?.stock.pagination}
            onPageChange={setStockPage}
          />
        </div>
      </Modal>
    </div>
  );
}
