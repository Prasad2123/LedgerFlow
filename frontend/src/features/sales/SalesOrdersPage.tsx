import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, FileSpreadsheet, Plus, Trash2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  QuickAddCustomerModal,
  QuickAddProductModal,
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
import { WhatsAppShareButton } from '../../components/WhatsAppShareButton';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Customer, PaginatedData, Product, Warehouse } from '../../types/api';
import { formatCurrency, formatDate, hasSellingPrice } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

interface SalesOrderRow {
  id: string;
  orderNumber: string;
  orderDate: string;
  expectedDeliveryDate: string | null;
  customerNameSnapshot: string;
  customerPhone?: string | null;
  warehouseId: string;
  warehouseName: string;
  status: string;
  grandTotal: string;
}

interface SalesOrderDetail {
  order: SalesOrderRow & { notes: string | null; quotationId: string | null };
  items: Array<{
    id: string;
    productId: string;
    productNameSnapshot: string;
    skuSnapshot: string;
    quantity: string;
    fulfilledQuantity: string;
    unitPrice: string;
    lineTotal: string;
  }>;
}

export function SalesOrdersPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canManage = hasPermission('sales_orders:manage');
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [fulfilQtys, setFulfilQtys] = useState<Record<string, string>>({});

  const [customerId, setCustomerId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Array<{ productId: string; quantity: string; unitPrice: string }>>([
    { productId: '', quantity: '1', unitPrice: '' },
  ]);
  const [custQuickOpen, setCustQuickOpen] = useState(false);
  const [custInitialName, setCustInitialName] = useState('');
  const [whQuickOpen, setWhQuickOpen] = useState(false);
  const [whInitialName, setWhInitialName] = useState('');
  const [prodQuickOpen, setProdQuickOpen] = useState(false);
  const [prodInitialName, setProdInitialName] = useState('');
  const [pendingProdLineIdx, setPendingProdLineIdx] = useState<number | null>(null);
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [extraWarehouses, setExtraWarehouses] = useState<Warehouse[]>([]);
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);

  const listQ = useQuery({
    queryKey: ['sales-orders', page, search, statusFilter],
    queryFn: () => {
      const p = new URLSearchParams({ page: String(page), limit: '15' });
      if (search) p.set('search', search);
      if (statusFilter) p.set('status', statusFilter);
      return apiClient.get<PaginatedData<SalesOrderRow>>(`/sales-orders?${p.toString()}`);
    },
  });

  const detailQ = useQuery({
    queryKey: ['sales-order', detailId],
    enabled: Boolean(detailId),
    queryFn: () => apiClient.get<SalesOrderDetail>(`/sales-orders/${detailId}`),
  });

  useEffect(() => {
    if (detailQ.data) {
      const map: Record<string, string> = {};
      for (const it of detailQ.data.items) {
        const rem = Math.max(0, Number(it.quantity) - Number(it.fulfilledQuantity));
        map[it.id] = String(rem);
      }
      setFulfilQtys(map);
    }
  }, [detailQ.data]);

  const customersQ = useQuery({
    queryKey: ['customers-lookup-so'],
    enabled: createOpen,
    queryFn: () => apiClient.get<PaginatedData<Customer>>('/customers?limit=200'),
  });

  const warehousesQ = useQuery({
    queryKey: ['warehouses-active'],
    enabled: createOpen,
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
  });

  const productsQ = useQuery({
    queryKey: ['products-lookup-so'],
    enabled: createOpen,
    queryFn: () => apiClient.get<PaginatedData<Product>>('/products?limit=200&status=active'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/sales-orders', {
        customerId: customerId || null,
        warehouseId: warehouseId || undefined,
        expectedDeliveryDate: expectedDeliveryDate || undefined,
        notes: notes || undefined,
        items: lines
          .filter((l) => l.productId && Number(l.quantity) > 0)
          .map((l) => ({
            productId: l.productId,
            quantity: Number(l.quantity),
            unitPrice: l.unitPrice ? Number(l.unitPrice) : undefined,
          })),
      }),
    onSuccess: () => {
      syncEntity(qc, 'salesOrders', { businessId: activeOrg?.organizationId });
      setCreateOpen(false);
      setCustomerId('');
      setNotes('');
      setLines([{ productId: '', quantity: '1', unitPrice: '' }]);
      showToast('success', 'Sales order created');
    },
    onError: (err) => {
      showToast('error', 'Failed to create order', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'confirmed' | 'cancelled' }) =>
      apiClient.post(`/sales-orders/${id}/status`, { status }),
    onSuccess: (_, vars) => {
      syncEntity(qc, 'salesOrders', { businessId: activeOrg?.organizationId });
      qc.invalidateQueries({ queryKey: ['sales-order', vars.id] });
      showToast('success', `Order ${vars.status}`);
    },
    onError: (err) => {
      showToast('error', 'Status update failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const convertMutation = useMutation({
    mutationFn: (id: string) => {
      const items = Object.entries(fulfilQtys)
        .filter(([, q]) => Number(q) > 0)
        .map(([orderItemId, q]) => ({ orderItemId, quantity: Number(q) }));
      return apiClient.post<{ id: string; invoiceNumber: string }>(`/sales-orders/${id}/convert-to-invoice`, {
        finalizeImmediately: false,
        items,
      });
    },
    onSuccess: (inv) => {
      syncEntity(qc, 'salesOrders', { businessId: activeOrg?.organizationId });
      syncEntity(qc, 'invoices', { businessId: activeOrg?.organizationId });
      qc.invalidateQueries({ queryKey: ['sales-order', detailId] });
      showToast('success', `Invoice ${inv.invoiceNumber} created from order`);
      navigate(`/sales/invoices/${inv.id}`);
    },
    onError: (err) => {
      showToast('error', 'Fulfilment failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const products = productsQ.data?.items ?? [];

  const columns: ColumnDef<SalesOrderRow>[] = [
    { key: 'orderNumber', header: 'Order #', render: (o) => <span className="font-mono font-medium">{o.orderNumber}</span> },
    { key: 'orderDate', header: 'Order Date', render: (o) => formatDate(o.orderDate) },
    { key: 'customerNameSnapshot', header: 'Customer', render: (o) => o.customerNameSnapshot },
    { key: 'warehouseName', header: 'Warehouse', render: (o) => o.warehouseName },
    { key: 'grandTotal', header: 'Total', align: 'right', render: (o) => <span className="font-semibold">{formatCurrency(o.grandTotal, currency)}</span> },
    { key: 'status', header: 'Status', render: (o) => <StatusBadge status={o.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (o) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => setDetailId(o.id)}>
            <Eye className="w-3.5 h-3.5 mr-1" />
            Manage
          </Button>
          <WhatsAppShareButton
            compact
            variant="ghost"
            documentType="SALES_ORDER"
            documentId={o.id}
            documentNumber={o.orderNumber}
            customerName={o.customerNameSnapshot}
            customerPhone={o.customerPhone}
            totalAmount={o.grandTotal}
            currency={currency}
          />
          {canManage && o.status === 'draft' && (
            <Button size="sm" variant="secondary" onClick={() => statusMutation.mutate({ id: o.id, status: 'confirmed' })}>
              <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
              Confirm
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Orders"
        subtitle="Manage confirmed customer orders and fulfil them partially or fully into tax invoices"
        actions={
          canManage ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" />
              New Sales Order
            </Button>
          ) : undefined
        }
      />

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={listQ.data?.items ?? []}
          rowKey={(o) => o.id}
          isLoading={listQ.isLoading}
          search={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          searchPlaceholder="Search order # or customer..."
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
                <option value="confirmed">Confirmed</option>
                <option value="partially_fulfilled">Partially Fulfilled</option>
                <option value="fulfilled">Fulfilled</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </div>
          }
        />
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Sales Order" maxWidth="max-w-3xl">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Customer"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              addNewLabel="Add New Customer"
              onAddNew={
                hasPermission('customers:manage')
                  ? (q) => {
                      setCustInitialName(q);
                      setCustQuickOpen(true);
                    }
                  : undefined
              }
            >
              <option value="">Walk-in Customer</option>
              {mergeCreated(customersQ.data?.items, extraCustomers).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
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
              label="Expected Delivery"
              type="date"
              value={expectedDeliveryDate}
              onChange={(e) => setExpectedDeliveryDate(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-ink">Order Items</label>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setLines((p) => [...p, { productId: '', quantity: '1', unitPrice: '' }])}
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
                            ? {
                                ...x,
                                productId: e.target.value,
                                unitPrice: prod && hasSellingPrice(prod.sellingPrice) ? String(prod.sellingPrice) : '',
                              }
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
                    placeholder="Rate"
                    value={line.unitPrice}
                    onChange={(e) =>
                      setLines((p) =>
                        p.map((x, i) => (i === idx ? { ...x, unitPrice: e.target.value } : x)),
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

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Create Order
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title={detailQ.data ? `Sales Order ${detailQ.data.order.orderNumber}` : 'Order Details'}
        maxWidth="max-w-5xl"
      >
        {detailQ.isLoading || !detailQ.data ? (
          <p className="py-8 text-center text-sm text-ink-secondary">Loading order...</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-canvas border border-line rounded-md p-3 text-xs">
              <div>
                <p className="text-ink-muted">Customer</p>
                <p className="font-semibold text-ink">{detailQ.data.order.customerNameSnapshot}</p>
              </div>
              <div>
                <p className="text-ink-muted">Warehouse</p>
                <p className="font-semibold text-ink">{detailQ.data.order.warehouseName}</p>
              </div>
              <div>
                <p className="text-ink-muted">Total</p>
                <p className="font-semibold text-ink">{formatCurrency(detailQ.data.order.grandTotal, currency)}</p>
              </div>
              <StatusBadge status={detailQ.data.order.status} />
            </div>

            <div className="border border-line rounded-md overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-canvas text-xs text-ink-secondary uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">Item</th>
                    <th className="px-3 py-2 text-right">Ordered</th>
                    <th className="px-3 py-2 text-right">Fulfilled</th>
                    <th className="px-3 py-2 text-right">Invoice Now</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {detailQ.data.items.map((it) => {
                    const remaining = Math.max(0, Number(it.quantity) - Number(it.fulfilledQuantity));
                    return (
                      <tr key={it.id}>
                        <td className="px-3 py-2">
                          <span className="font-medium text-ink">{it.productNameSnapshot}</span>
                          <span className="text-xs text-ink-muted font-mono ml-1.5">({it.skuSnapshot})</span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{it.quantity}</td>
                        <td className="px-3 py-2 text-right font-mono">{it.fulfilledQuantity}</td>
                        <td className="px-3 py-2 text-right">
                          {remaining > 0 && ['confirmed', 'partially_fulfilled'].includes(detailQ.data!.order.status) ? (
                            <input
                              type="number"
                              min="0"
                              max={remaining}
                              step="0.01"
                              className="w-24 h-8 px-2 text-right rounded border border-line-strong bg-surface text-ink text-xs"
                              value={fulfilQtys[it.id] ?? '0'}
                              onChange={(e) =>
                                setFulfilQtys((p) => ({ ...p, [it.id]: e.target.value }))
                              }
                            />
                          ) : (
                            <span className="text-xs text-ink-muted">Complete</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {canManage && (
              <div className="flex flex-wrap justify-end gap-2">
                <WhatsAppShareButton
                  documentType="SALES_ORDER"
                  documentId={detailQ.data.order.id}
                  documentNumber={detailQ.data.order.orderNumber}
                  customerName={detailQ.data.order.customerNameSnapshot}
                  customerPhone={detailQ.data.order.customerPhone}
                  totalAmount={detailQ.data.order.grandTotal}
                  currency={currency}
                />
                {detailQ.data.order.status === 'draft' && (
                  <Button
                    size="sm"
                    onClick={() => statusMutation.mutate({ id: detailQ.data!.order.id, status: 'confirmed' })}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                    Confirm Order
                  </Button>
                )}
                {['draft', 'confirmed'].includes(detailQ.data.order.status) && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => statusMutation.mutate({ id: detailQ.data!.order.id, status: 'cancelled' })}
                  >
                    <XCircle className="w-3.5 h-3.5 mr-1 text-status-danger" />
                    Cancel Order
                  </Button>
                )}
                {['confirmed', 'partially_fulfilled'].includes(detailQ.data.order.status) && (
                  <Button
                    size="sm"
                    onClick={() => convertMutation.mutate(detailQ.data!.order.id)}
                    isLoading={convertMutation.isPending}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 mr-1" />
                    Generate Draft Invoice for Qty
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <QuickAddCustomerModal
        open={custQuickOpen}
        onClose={() => setCustQuickOpen(false)}
        initialName={custInitialName}
        onCreated={(cust) => {
          setExtraCustomers((p) => [...p, cust]);
          setCustomerId(cust.id);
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
                  ? {
                      ...x,
                      productId: prod.id,
                      unitPrice: hasSellingPrice(prod.sellingPrice) ? String(prod.sellingPrice) : '',
                    }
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
