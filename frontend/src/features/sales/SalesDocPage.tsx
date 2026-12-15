import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRightCircle,
  Barcode,
  FilePlus2,
  Plus,
  Printer,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  QuickAddCustomerModal,
  QuickAddProductModal,
  QuickAddWarehouseModal,
} from '../../components/quick-add';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { WhatsAppShareButton } from '../../components/WhatsAppShareButton';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Customer, PaginatedData, Product, SalesInvoice, Warehouse } from '../../types/api';
import {
  formatCurrency,
  formatDate,
  formatSellingPrice,
  hasSellingPrice,
  todayIso,
} from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

export type SalesDocMode =
  | 'pos_bill'
  | 'proforma'
  | 'dispatch_challan'
  | 'export'
  | 'sales_adjustment';

const MODE_CONFIG: Record<
  SalesDocMode,
  {
    title: string;
    subtitle: string;
    docTypeQuery: string;
    createLabel: string;
    emptyText: string;
  }
> = {
  pos_bill: {
    title: 'Counter POS',
    subtitle: 'Fast single-screen retail billing with barcode lookup, instant tender toggle, and receipt print',
    docTypeQuery: 'pos_bill',
    createLabel: 'Complete & Print POS Bill',
    emptyText: 'No Counter POS bills recorded yet.',
  },
  proforma: {
    title: 'Proforma Bills',
    subtitle: 'Pre-tax proforma quotes (no stock or GST impact) with 1-click Tax Invoice conversion',
    docTypeQuery: 'proforma',
    createLabel: 'New Proforma Bill',
    emptyText: 'No Proforma Bills created yet.',
  },
  dispatch_challan: {
    title: 'Dispatch Challans',
    subtitle: 'Track goods dispatched on delivery/approval; deducts stock now and converts to invoice cleanly',
    docTypeQuery: 'dispatch_challan',
    createLabel: 'New Dispatch Challan',
    emptyText: 'No Dispatch Challans recorded yet.',
  },
  export: {
    title: 'Export Billing',
    subtitle: 'Export Tax & Export Proforma billing with foreign currency, LUT/Bond, Port Code & Shipping Bill',
    docTypeQuery: 'export_tax',
    createLabel: 'New Export Bill',
    emptyText: 'No Export Bills created yet.',
  },
  sales_adjustment: {
    title: 'Sales Adjustments',
    subtitle: 'Upward price or tax adjustments linked to existing invoices updating party receivables',
    docTypeQuery: 'sales_adjustment',
    createLabel: 'New Sales Adjustment',
    emptyText: 'No Sales Adjustments posted yet.',
  },
};

interface CartLine {
  productId: string;
  name: string;
  sku: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
}

export function SalesDocPage({ mode }: { mode: SalesDocMode }) {
  const cfg = MODE_CONFIG[mode];
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const orgCurrency = activeOrg?.currency || 'INR';

  const [custQuickOpen, setCustQuickOpen] = useState(false);
  const [custInitialName, setCustInitialName] = useState('');
  const [whQuickOpen, setWhQuickOpen] = useState(false);
  const [whInitialName, setWhInitialName] = useState('');
  const [prodQuickOpen, setProdQuickOpen] = useState(false);
  const [prodInitialName, setProdInitialName] = useState('');
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);
  const [extraWarehouses, setExtraWarehouses] = useState<Warehouse[]>([]);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [exportSubFilter, setExportSubFilter] = useState<'export_tax' | 'export_proforma'>('export_tax');
  const [createOpen, setCreateOpen] = useState(mode === 'pos_bill');

  // Shared form state
  const [customerId, setCustomerId] = useState('');
  const [walkInName, setWalkInName] = useState('Walk-in Customer');
  const [warehouseId, setWarehouseId] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayIso());
  const [posTender, setPosTender] = useState<'cash' | 'upi' | 'card'>('cash');
  const [posSearch, setPosSearch] = useState('');
  const [notes, setNotes] = useState('');

  // Export fields
  const [exportType, setExportType] = useState<'export_tax' | 'export_proforma'>('export_tax');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [exchangeRate, setExchangeRate] = useState('84.50');
  const [lutBondNumber, setLutBondNumber] = useState('');
  const [portCode, setPortCode] = useState('');
  const [shippingBillNumber, setShippingBillNumber] = useState('');
  const [shippingBillDate, setShippingBillDate] = useState('');

  // Adjustment link
  const [parentInvoiceId, setParentInvoiceId] = useState('');

  const [lines, setLines] = useState<CartLine[]>([]);

  const activeDocFilter = mode === 'export' ? exportSubFilter : cfg.docTypeQuery;

  const docsQ = useQuery({
    queryKey: ['sales-docs', mode, exportSubFilter, page, search, activeOrg?.organizationId],
    queryFn: () => {
      const p = new URLSearchParams({
        page: String(page),
        limit: '15',
        docType: activeDocFilter,
      });
      if (search) p.set('search', search);
      return apiClient.get<PaginatedData<SalesInvoice>>(`/sales/invoices?${p.toString()}`);
    },
  });

  const productsQ = useQuery({
    queryKey: ['products-doc-builder', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Product>>('/products?limit=100&status=active'),
  });

  const customersQ = useQuery({
    queryKey: ['customers-doc-builder', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Customer>>('/customers?limit=100&status=active'),
  });

  const warehousesQ = useQuery({
    queryKey: ['warehouses-doc-builder', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
  });

  const invoicesLookupQ = useQuery({
    queryKey: ['invoices-adj-lookup', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<PaginatedData<SalesInvoice>>('/sales/invoices?limit=50&docType=tax_invoice&status=finalized'),
    enabled: mode === 'sales_adjustment',
  });

  const productsList = mergeCreated(productsQ.data?.items, extraProducts);
  const customersList = mergeCreated(customersQ.data?.items, extraCustomers);
  const warehousesList = mergeCreated(warehousesQ.data, extraWarehouses);

  const canAddCustomer = hasPermission('customers:manage');
  const canAddProduct = hasPermission('products:create');
  const canAddWarehouse = hasPermission('warehouses:manage');
  const filteredPosProducts = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    if (!q) return productsList.slice(0, 12);
    return productsList
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q)),
      )
      .slice(0, 12);
  }, [productsList, posSearch]);

  const addProductToCart = (prod: Product) => {
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.productId === prod.id);
      if (idx >= 0) {
        return prev.map((l, i) =>
          i === idx ? { ...l, quantity: String(Number(l.quantity) + 1) } : l,
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          name: prod.name,
          sku: prod.sku,
          quantity: '1',
          unitPrice: hasSellingPrice(prod.sellingPrice) ? String(Number(prod.sellingPrice)) : '',
          taxRate: String(Number(prod.taxRate)),
        },
      ];
    });
  };

  const cartEstimatedTotal = useMemo(() => {
    return lines.reduce((sum, l) => {
      const base = Number(l.quantity || 0) * Number(l.unitPrice || 0);
      const gst = mode === 'proforma' || (mode === 'export' && exportType === 'export_proforma') ? 0 : base * (Number(l.taxRate || 0) / 100);
      return sum + base + gst;
    }, 0);
  }, [lines, mode, exportType]);

  const createMutation = useMutation({
    mutationFn: () => {
      const targetDocType =
        mode === 'export' ? exportType : (cfg.docTypeQuery as SalesInvoice['docType']);
      const shouldFinalize =
        mode === 'pos_bill' ||
        mode === 'dispatch_challan' ||
        mode === 'sales_adjustment' ||
        mode === 'proforma' ||
        mode === 'export';

      return apiClient.post<{ invoice: SalesInvoice }>('/sales/invoices', {
        docType: targetDocType,
        customerId: customerId || null,
        walkInCustomerName: walkInName || 'Walk-in Customer',
        warehouseId: warehouseId || undefined,
        invoiceDate,
        notes: notes || undefined,
        currencyCode: mode === 'export' ? currencyCode : undefined,
        exchangeRate: mode === 'export' ? Number(exchangeRate) : undefined,
        lutBondNumber: mode === 'export' ? lutBondNumber || undefined : undefined,
        portCode: mode === 'export' ? portCode || undefined : undefined,
        shippingBillNumber: mode === 'export' ? shippingBillNumber || undefined : undefined,
        shippingBillDate: mode === 'export' && shippingBillDate ? shippingBillDate : undefined,
        parentInvoiceId: mode === 'sales_adjustment' && parentInvoiceId ? parentInvoiceId : undefined,
        finalizeImmediately: shouldFinalize,
        initialPayment:
          mode === 'pos_bill' && cartEstimatedTotal > 0
            ? {
                amount: Number(cartEstimatedTotal.toFixed(2)),
                paymentMethod: posTender,
              }
            : undefined,
        items: lines.map((l) => ({
          productId: l.productId,
          quantity: Number(l.quantity),
          unitPrice: Number(l.unitPrice || 0),
          taxRate: Number(l.taxRate),
        })),
        idempotencyKey: `sales-${mode}-${Date.now()}`,
      });
    },
    onSuccess: (res) => {
      syncEntity(qc, 'invoices', { businessId: activeOrg?.organizationId });
      showToast('success', `${res.invoice.invoiceNumber} created`);
      setLines([]);
      if (mode !== 'pos_bill') {
        setCreateOpen(false);
      } else {
        navigate(`/sales/invoices/${res.invoice.id}`);
      }
    },
    onError: (err) => {
      showToast('error', 'Failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const convertMutation = useMutation({
    mutationFn: (id: string) => apiClient.post<{ invoice: SalesInvoice }>(`/sales/invoices/${id}/convert`, {}),
    onSuccess: (res) => {
      syncEntity(qc, 'invoices', { businessId: activeOrg?.organizationId });
      showToast('success', `Converted to ${res.invoice.invoiceNumber}`);
      navigate(`/sales/invoices/${res.invoice.id}`);
    },
    onError: (err) => {
      showToast('error', 'Conversion failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiClient.post('/trash/delete', { entityType: 'sales_invoice', entityId: id }),
    onSuccess: () => {
      syncEntity(qc, 'invoices', { businessId: activeOrg?.organizationId });
      showToast('success', 'Moved to Trash & Recovery');
    },
    onError: (err) => {
      showToast('error', 'Delete failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const columns: ColumnDef<SalesInvoice>[] = [
    {
      key: 'invoiceNumber',
      header: 'Doc #',
      render: (d) => (
        <Link to={`/sales/invoices/${d.id}`} className="font-semibold text-brand hover:underline">
          {d.invoiceNumber}
        </Link>
      ),
    },
    { key: 'invoiceDate', header: 'Date', render: (d) => formatDate(d.invoiceDate) },
    { key: 'customerNameSnapshot', header: 'Customer / Party', render: (d) => d.customerNameSnapshot },
    {
      key: 'status',
      header: 'Status',
      render: (d) => <StatusBadge status={d.status} />,
    },
    {
      key: 'grandTotal',
      header: 'Total',
      align: 'right',
      render: (d) => (
        <span className="font-medium">
          {formatCurrency(d.grandTotal, d.currencyCode || orgCurrency)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (d) => (
        <div className="inline-flex items-center gap-1.5">
          <Link
            to={`/sales/invoices/${d.id}`}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-line hover:bg-surface-subtle text-ink"
          >
            <Printer className="h-3.5 w-3.5" />
            View / Print
          </Link>
          <WhatsAppShareButton
            compact
            variant="ghost"
            documentType="INVOICE"
            documentId={d.id}
            documentNumber={d.invoiceNumber}
            documentLabel={
              mode === 'proforma'
                ? 'Proforma Bill'
                : mode === 'pos_bill'
                  ? 'POS Receipt'
                  : mode === 'dispatch_challan'
                    ? 'Dispatch Challan'
                    : 'Invoice'
            }
            customerName={d.customerNameSnapshot}
            customerPhone={d.customerPhoneSnapshot}
            totalAmount={d.grandTotal}
            balanceDue={d.balanceDue}
            currency={d.currencyCode || orgCurrency}
          />
          {(mode === 'proforma' || mode === 'dispatch_challan' || mode === 'export') &&
            d.status !== 'converted' &&
            d.docType !== 'export_tax' && (
              <Button
                size="sm"
                onClick={() => convertMutation.mutate(d.id)}
                isLoading={convertMutation.isPending}
              >
                <ArrowRightCircle className="h-3.5 w-3.5" />
                Convert to Invoice
              </Button>
            )}
          <button
            type="button"
            onClick={() => deleteMutation.mutate(d.id)}
            title="Move to Trash"
            className="p-1.5 rounded text-ink-secondary hover:text-red-600 hover:bg-surface-subtle"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={cfg.title}
        subtitle={cfg.subtitle}
        actions={
          mode !== 'pos_bill' && (
            <Button onClick={() => setCreateOpen(true)}>
              <FilePlus2 className="h-4 w-4" />
              {cfg.createLabel}
            </Button>
          )
        }
      />

      {mode === 'pos_bill' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Quick Product Picker */}
          <Card className="lg:col-span-7 p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Barcode className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={posSearch}
                  onChange={(e) => setPosSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && filteredPosProducts.length === 1) {
                      addProductToCart(filteredPosProducts[0]);
                      setPosSearch('');
                    }
                  }}
                  placeholder="Scan barcode or search product / SKU..."
                  className="w-full h-10 pl-9 pr-3 text-sm rounded-md border border-line bg-surface text-ink"
                />
              </div>
              <Select
                size="sm"
                searchable={false}
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                aria-label="POS Warehouse"
                addNewLabel="Add New Warehouse"
                onAddNew={
                  canAddWarehouse
                    ? (q) => {
                        setWhInitialName(q);
                        setWhQuickOpen(true);
                      }
                    : undefined
                }
              >
                <option value="">Default Store / Warehouse</option>
                {warehousesList.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}{w.isShared ? ' [Shared]' : ''}
                  </option>
                ))}
              </Select>
              {canAddProduct && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setProdInitialName(posSearch.trim());
                    setProdQuickOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {posSearch.trim() ? `Add "${posSearch.trim()}"` : 'Add Product'}
                </Button>
              )}
            </div>

            {filteredPosProducts.length === 0 ? (
              <div className="py-8 text-center border border-dashed border-line rounded-lg space-y-2">
                <p className="text-xs text-ink-secondary">
                  No products found{posSearch.trim() ? ` matching "${posSearch.trim()}"` : ''}.
                </p>
                {canAddProduct && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setProdInitialName(posSearch.trim());
                      setProdQuickOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {posSearch.trim()
                      ? `Add "${posSearch.trim()}" as new product`
                      : 'Add New Product'}
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {filteredPosProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProductToCart(p)}
                    className="text-left p-3 rounded-lg border border-line bg-surface hover:border-brand hover:bg-surface-subtle transition-colors"
                  >
                    <div className="font-medium text-sm text-ink truncate">{p.name}</div>
                    <div className="text-xs text-ink-secondary">{p.sku}</div>
                    <div className="mt-1.5 flex items-center justify-between text-xs font-semibold text-brand">
                      <span>{formatSellingPrice(p.sellingPrice, orgCurrency)}</span>
                      <Badge variant="neutral">Stock: {Number(p.currentStock ?? 0)}</Badge>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>

          {/* Right Cart & Payment */}
          <Card className="lg:col-span-5 p-4 flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-line pb-2">
                <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
                  <ShoppingCart className="h-4 w-4 text-brand" />
                  Current Counter Cart ({lines.length})
                </h2>
                {lines.length > 0 && (
                  <button type="button" onClick={() => setLines([])} className="text-xs text-red-600 hover:underline">
                    Clear Cart
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Select
                  label="Customer (Optional)"
                  size="sm"
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  addNewLabel="Add New Customer"
                  onAddNew={
                    canAddCustomer
                      ? (q) => {
                          setCustInitialName(q);
                          setCustQuickOpen(true);
                        }
                      : undefined
                  }
                >
                  <option value="">Walk-in Customer</option>
                  {customersList.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
                {!customerId && (
                  <Input
                    label="Walk-in Name"
                    value={walkInName}
                    onChange={(e) => setWalkInName(e.target.value)}
                  />
                )}
              </div>

              <div className="divide-y divide-line max-h-60 overflow-y-auto">
                {lines.length === 0 ? (
                  <p className="text-xs text-ink-secondary py-6 text-center">
                    Click products on the left or scan a barcode to add items.
                  </p>
                ) : (
                  lines.map((l, idx) => (
                    <div key={l.productId} className="py-2 flex items-center gap-2 text-xs">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-ink truncate">{l.name}</div>
                        <div className="text-[11px] text-ink-muted">{l.sku}</div>
                      </div>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Rate"
                        aria-label={`Rate for ${l.name}`}
                        value={l.unitPrice}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, unitPrice: e.target.value } : row)),
                          )
                        }
                        className="w-20 h-8 px-2 rounded border border-line bg-surface text-ink text-right"
                      />
                      <input
                        type="number"
                        min="1"
                        aria-label={`Quantity for ${l.name}`}
                        value={l.quantity}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, quantity: e.target.value } : row)),
                          )
                        }
                        className="w-16 h-8 px-2 rounded border border-line bg-surface text-ink text-right"
                      />
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-ink-muted hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-3 border-t border-line pt-3">
              <div className="flex items-center justify-between text-base font-semibold text-ink">
                <span>Payable Total</span>
                <span>{formatCurrency(cartEstimatedTotal, orgCurrency)}</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['cash', 'upi', 'card'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setPosTender(t)}
                    className={`h-9 rounded-md border text-xs font-semibold uppercase transition-colors ${
                      posTender === t
                        ? 'bg-brand text-white border-brand'
                        : 'bg-surface border-line text-ink hover:bg-surface-subtle'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <Button
                className="w-full"
                disabled={lines.length === 0}
                isLoading={createMutation.isPending}
                onClick={() => createMutation.mutate()}
              >
                {cfg.createLabel}
              </Button>
            </div>
          </Card>
        </div>
      )}

      <DataTable
        columns={columns}
        data={docsQ.data?.items ?? []}
        rowKey={(d) => d.id}
        isLoading={docsQ.isLoading}
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Search document # or party..."
        pagination={docsQ.data?.pagination}
        onPageChange={setPage}
        emptyMessage={cfg.emptyText}
        filters={
          mode === 'export' ? (
            <div className="w-48">
              <Select
                size="sm"
                searchable={false}
                value={exportSubFilter}
                onChange={(e) => setExportSubFilter(e.target.value as 'export_tax' | 'export_proforma')}
              >
                <option value="export_tax">Export Tax Bills</option>
                <option value="export_proforma">Export Proforma</option>
              </Select>
            </div>
          ) : undefined
        }
      />

      {mode !== 'pos_bill' && (
          <Modal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          title={cfg.createLabel}
          maxWidth="max-w-3xl"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select
                label="Customer"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                addNewLabel="Add New Customer"
                onAddNew={
                  canAddCustomer
                    ? (q) => {
                        setCustInitialName(q);
                        setCustQuickOpen(true);
                      }
                    : undefined
                }
              >
                <option value="">Walk-in / Manual Party</option>
                {customersList.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
              {!customerId && (
                <Input label="Party Name" value={walkInName} onChange={(e) => setWalkInName(e.target.value)} />
              )}
              <Input label="Document Date" type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
              <Select
                label="Warehouse"
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                addNewLabel="Add New Warehouse"
                onAddNew={
                  canAddWarehouse
                    ? (q) => {
                        setWhInitialName(q);
                        setWhQuickOpen(true);
                      }
                    : undefined
                }
              >
                <option value="">Default Warehouse</option>
                {warehousesList.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}{w.isShared ? ' [Shared]' : ''}
                  </option>
                ))}
              </Select>
            </div>

            {mode === 'export' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-surface-subtle border border-line">
                <Select
                  label="Export Bill Type"
                  value={exportType}
                  onChange={(e) => setExportType(e.target.value as 'export_tax' | 'export_proforma')}
                >
                  <option value="export_tax">Export Tax Bill</option>
                  <option value="export_proforma">Export Proforma</option>
                </Select>
                <Select label="Currency" value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)}>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="INR">INR (₹)</option>
                </Select>
                <Input label="Exchange Rate" type="number" step="0.01" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} />
                <Input label="LUT / Bond Number" value={lutBondNumber} onChange={(e) => setLutBondNumber(e.target.value)} />
                <Input label="Port Code" value={portCode} onChange={(e) => setPortCode(e.target.value)} />
                <Input label="Shipping Bill No." value={shippingBillNumber} onChange={(e) => setShippingBillNumber(e.target.value)} />
                <Input label="Shipping Bill Date" type="date" value={shippingBillDate} onChange={(e) => setShippingBillDate(e.target.value)} />
              </div>
            )}

            {mode === 'sales_adjustment' && (
              <Select
                label="Link to Existing Sales Invoice"
                value={parentInvoiceId}
                onChange={(e) => {
                  const id = e.target.value;
                  setParentInvoiceId(id);
                  const found = (invoicesLookupQ.data?.items ?? []).find((x) => x.id === id);
                  if (found?.customerId) setCustomerId(found.customerId);
                }}
              >
                <option value="">Select Invoice to Adjust...</option>
                {(invoicesLookupQ.data?.items ?? []).map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} · {inv.customerNameSnapshot} ({formatCurrency(inv.grandTotal, orgCurrency)})
                  </option>
                ))}
              </Select>
            )}

            {/* Shared Line Builder */}
            <div className="space-y-2 border-t border-line pt-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-ink">Line Items</span>
                <Select
                  size="sm"
                  value=""
                  onChange={(e) => {
                    const p = productsList.find((x) => x.id === e.target.value);
                    if (p) addProductToCart(p);
                  }}
                  addNewLabel="Add New Product"
                  onAddNew={
                    canAddProduct
                      ? (q) => {
                          setProdInitialName(q);
                          setProdQuickOpen(true);
                        }
                      : undefined
                  }
                >
                  <option value="">+ Add Product...</option>
                  {productsList.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                  ))}
                </Select>
              </div>
              {lines.map((l, idx) => (
                <div key={l.productId} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <div className="col-span-5 font-medium text-ink truncate">{l.name}</div>
                  <div className="col-span-2">
                    <input
                      type="number"
                      min="1"
                      value={l.quantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)),
                        )
                      }
                      className="w-full h-9 px-2 rounded border border-line bg-surface text-ink"
                    />
                  </div>
                  <div className="col-span-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Enter rate"
                      value={l.unitPrice}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r)),
                        )
                      }
                      className="w-full h-9 px-2 rounded border border-line bg-surface text-ink"
                    />
                  </div>
                  <div className="col-span-2">
                    <input
                      type="number"
                      min="0"
                      value={l.taxRate}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, taxRate: e.target.value } : r)),
                        )
                      }
                      className="w-full h-9 px-2 rounded border border-line bg-surface text-ink"
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 text-ink-muted hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <Input label="Notes / Remarks" value={notes} onChange={(e) => setNotes(e.target.value)} />

            <div className="flex items-center justify-between pt-3 border-t border-line">
              <div className="text-sm font-semibold text-ink">
                Total: {formatCurrency(cartEstimatedTotal, mode === 'export' ? currencyCode : orgCurrency)}
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
                <Button
                  disabled={lines.length === 0}
                  isLoading={createMutation.isPending}
                  onClick={() => createMutation.mutate()}
                >
                  Save Document
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}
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
        onClose={() => setProdQuickOpen(false)}
        initialName={prodInitialName}
        onCreated={(prod) => {
          setExtraProducts((p) => [...p, prod]);
          addProductToCart(prod);
          setPosSearch('');
        }}
      />
    </div>
  );
}
