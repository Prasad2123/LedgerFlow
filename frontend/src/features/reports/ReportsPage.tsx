import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  IndianRupee,
  Printer,
  TrendingUp,
  Warehouse,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatCard } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginationMeta } from '../../types/api';
import { formatCurrency, formatDate } from '../../utils/format';
import { VisualAnalyticsTab } from './components/VisualAnalyticsTab';

export type ReportTab =
  | 'visual'
  | 'sales'
  | 'product-sales'
  | 'customer-sales'
  | 'purchases'
  | 'stock'
  | 'warehouse-stock'
  | 'dead-stock'
  | 'near-expiry'
  | 'tax-summary'
  | 'profit-loss'
  | 'payments'
  | 'stock-movements';

interface ReportTabMeta {
  id: ReportTab;
  label: string;
  hasDateRange?: boolean;
  hasSearch?: boolean;
  hasDays?: boolean;
  serverCsv?: boolean;
}

const REPORT_TABS: ReportTabMeta[] = [
  { id: 'visual', label: 'Visual Insights' },
  { id: 'sales', label: 'Sales Register', hasDateRange: true, hasSearch: true, serverCsv: true },
  { id: 'product-sales', label: 'Product Margin', hasDateRange: true, hasSearch: true, serverCsv: true },
  { id: 'customer-sales', label: 'Customer Sales', hasDateRange: true, hasSearch: true, serverCsv: true },
  { id: 'purchases', label: 'Purchases', hasDateRange: true, hasSearch: true, serverCsv: true },
  { id: 'stock', label: 'Stock Valuation', hasSearch: true, serverCsv: true },
  { id: 'warehouse-stock', label: 'Warehouse Valuation' },
  { id: 'dead-stock', label: 'Dead & Slow Stock', hasDays: true },
  { id: 'near-expiry', label: 'Near Expiry', hasDays: true },
  { id: 'tax-summary', label: 'GST Tax Summary', hasDateRange: true, serverCsv: true },
  { id: 'profit-loss', label: 'Profit & Loss', hasDateRange: true },
  { id: 'payments', label: 'Payments', hasDateRange: true, hasSearch: true, serverCsv: true },
  { id: 'stock-movements', label: 'Stock Movements', hasDateRange: true, hasSearch: true },
];

type ReportRow = Record<string, unknown>;

function escapeCsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function triggerCsvDownload(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function ReportsPage({ initialTab = 'visual' }: { initialTab?: ReportTab }) {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const currency = activeOrg?.currency || 'INR';

  const [tab, setTab] = useState<ReportTab>(initialTab);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [days, setDays] = useState('60');
  const [deadView, setDeadView] = useState<'dead' | 'slow'>('dead');
  const [exporting, setExporting] = useState(false);

  const activeMeta = REPORT_TABS.find((t) => t.id === tab) ?? REPORT_TABS[0];

  const queryStr = useMemo(() => {
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('limit', '20');
    if (search && activeMeta.hasSearch) params.set('search', search);
    if (fromDate && activeMeta.hasDateRange) params.set('fromDate', fromDate);
    if (toDate && activeMeta.hasDateRange) params.set('toDate', toDate);
    if (activeMeta.hasDays) params.set('days', days);
    return params.toString();
  }, [page, search, fromDate, toDate, days, activeMeta]);

  const reportQ = useQuery({
    queryKey: ['report', tab, queryStr],
    queryFn: () => apiClient.get<unknown>(`/reports/${tab}?${queryStr}`),
    enabled: tab !== 'visual',
  });

  // Normalize heterogeneous report endpoint shapes cleanly
  const normalized = useMemo(() => {
    const raw = reportQ.data;
    if (!raw) {
      return {
        items: [] as ReportRow[],
        pagination: undefined as PaginationMeta | undefined,
        summary: undefined as Record<string, unknown> | undefined,
        extra: undefined as Record<string, unknown> | undefined,
      };
    }

    if (tab === 'warehouse-stock' && Array.isArray(raw)) {
      return { items: raw as ReportRow[] };
    }
    if (tab === 'near-expiry' && Array.isArray(raw)) {
      return { items: raw as ReportRow[] };
    }
    if (tab === 'dead-stock' && !Array.isArray(raw)) {
      const d = raw as { deadStock?: ReportRow[]; slowMoving?: ReportRow[]; cutoffDate?: string; windowDays?: number };
      const list = deadView === 'dead' ? d.deadStock ?? [] : d.slowMoving ?? [];
      return {
        items: list,
        summary: {
          deadCount: d.deadStock?.length ?? 0,
          slowCount: d.slowMoving?.length ?? 0,
          cutoffDate: d.cutoffDate,
          windowDays: d.windowDays,
        } as Record<string, unknown>,
      };
    }
    if (tab === 'tax-summary' && !Array.isArray(raw)) {
      const d = raw as { dateRange?: { fromDate: string; toDate: string }; summary?: Record<string, unknown>; byRate?: ReportRow[] };
      return {
        items: d.byRate ?? [],
        summary: d.summary,
        extra: d.dateRange as unknown as Record<string, unknown>,
      };
    }
    if (tab === 'profit-loss' && !Array.isArray(raw)) {
      const d = raw as { dateRange?: { fromDate: string; toDate: string }; summary?: Record<string, unknown>; expenseBreakdown?: ReportRow[] };
      return {
        items: d.expenseBreakdown ?? [],
        summary: d.summary,
        extra: d.dateRange as unknown as Record<string, unknown>,
      };
    }

    const std = raw as {
      items?: ReportRow[];
      pagination?: PaginationMeta;
      summary?: Record<string, unknown>;
    };
    return {
      items: std.items ?? [],
      pagination: std.pagination,
      summary: std.summary,
    };
  }, [reportQ.data, tab, deadView]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      if (activeMeta.serverCsv) {
        const params = new URLSearchParams();
        params.set('format', 'csv');
        if (search && activeMeta.hasSearch) params.set('search', search);
        if (fromDate && activeMeta.hasDateRange) params.set('fromDate', fromDate);
        if (toDate && activeMeta.hasDateRange) params.set('toDate', toDate);
        const csvText = await apiClient.get<string>(`/reports/${tab}?${params.toString()}`);
        triggerCsvDownload(`ledgerflow-${tab}.csv`, csvText);
      } else {
        const rows = normalized.items;
        if (rows.length === 0) {
          showToast('info', 'Nothing to export', 'There are no rows in this report view.');
          return;
        }
        const headers = Object.keys(rows[0]);
        const lines = [
          headers.map(escapeCsvCell).join(','),
          ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
        ];
        triggerCsvDownload(`ledgerflow-${tab}.csv`, lines.join('\n'));
      }
      showToast('success', 'CSV exported');
    } catch (err) {
      showToast('error', 'Export failed', err instanceof ApiClientError ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  };

  const renderColumns = (): ColumnDef<ReportRow>[] => {
    switch (tab) {
      case 'visual':
        return [];
      case 'sales':
        return [
          { key: 'invoiceNumber', header: 'Invoice #', render: (r) => <span className="font-mono font-medium">{String(r.invoiceNumber)}</span> },
          { key: 'invoiceDate', header: 'Date', render: (r) => formatDate(String(r.invoiceDate)) },
          { key: 'customerNameSnapshot', header: 'Customer', render: (r) => String(r.customerNameSnapshot) },
          { key: 'taxableAmount', header: 'Taxable', align: 'right', render: (r) => formatCurrency(String(r.taxableAmount), currency) },
          { key: 'taxAmount', header: 'Tax', align: 'right', render: (r) => formatCurrency(String(r.taxAmount), currency) },
          { key: 'grandTotal', header: 'Total', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(String(r.grandTotal), currency)}</span> },
          { key: 'estimatedGrossProfit', header: 'Est. Profit', align: 'right', render: (r) => formatCurrency(String(r.estimatedGrossProfit), currency) },
          { key: 'status', header: 'Status', render: (r) => <span className="capitalize text-xs">{String(r.status).replace('_', ' ')}</span> },
        ];
      case 'product-sales':
        return [
          { key: 'sku', header: 'SKU', render: (r) => <span className="font-mono text-xs">{String(r.sku)}</span> },
          { key: 'productName', header: 'Product', render: (r) => <span className="font-medium text-ink">{String(r.productName)}</span> },
          { key: 'quantitySold', header: 'Qty Sold', align: 'right', render: (r) => String(r.quantitySold) },
          { key: 'taxableAmount', header: 'Net Revenue', align: 'right', render: (r) => formatCurrency(String(r.taxableAmount), currency) },
          { key: 'taxAmount', header: 'Tax', align: 'right', render: (r) => formatCurrency(String(r.taxAmount), currency) },
          { key: 'cogs', header: 'COGS', align: 'right', render: (r) => formatCurrency(String(r.cogs), currency) },
          {
            key: 'grossProfit',
            header: 'Gross Profit',
            align: 'right',
            render: (r) => (
              <span className={Number(r.grossProfit) >= 0 ? 'font-semibold text-status-success' : 'font-semibold text-status-danger'}>
                {formatCurrency(String(r.grossProfit), currency)}
              </span>
            ),
          },
        ];
      case 'customer-sales':
        return [
          { key: 'customerName', header: 'Customer', render: (r) => <span className="font-medium text-ink">{String(r.customerName)}</span> },
          { key: 'invoiceCount', header: 'Invoices', align: 'right', render: (r) => String(r.invoiceCount) },
          { key: 'taxableAmount', header: 'Taxable', align: 'right', render: (r) => formatCurrency(String(r.taxableAmount), currency) },
          { key: 'taxAmount', header: 'Tax', align: 'right', render: (r) => formatCurrency(String(r.taxAmount), currency) },
          { key: 'totalInvoiced', header: 'Total Billed', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(String(r.totalInvoiced), currency)}</span> },
          { key: 'totalPaid', header: 'Paid', align: 'right', render: (r) => formatCurrency(String(r.totalPaid), currency) },
          { key: 'balanceDue', header: 'Balance Due', align: 'right', render: (r) => formatCurrency(String(r.balanceDue), currency) },
        ];
      case 'purchases':
        return [
          { key: 'purchaseNumber', header: 'Bill #', render: (r) => <span className="font-mono font-medium">{String(r.purchaseNumber)}</span> },
          { key: 'purchaseDate', header: 'Date', render: (r) => formatDate(String(r.purchaseDate)) },
          { key: 'supplierNameSnapshot', header: 'Supplier', render: (r) => String(r.supplierNameSnapshot) },
          { key: 'taxAmount', header: 'Tax', align: 'right', render: (r) => formatCurrency(String(r.taxAmount), currency) },
          { key: 'grandTotal', header: 'Total', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(String(r.grandTotal), currency)}</span> },
          { key: 'balanceDue', header: 'Due', align: 'right', render: (r) => formatCurrency(String(r.balanceDue), currency) },
        ];
      case 'stock':
        return [
          { key: 'sku', header: 'SKU', render: (r) => <span className="font-mono text-xs">{String(r.sku)}</span> },
          { key: 'name', header: 'Product', render: (r) => <span className="font-medium">{String(r.name)}</span> },
          { key: 'hsnSac', header: 'HSN/SAC', render: (r) => <span className="text-xs text-ink-muted">{String(r.hsnSac ?? '—')}</span> },
          { key: 'currentStock', header: 'Stock', align: 'right', render: (r) => `${r.currentStock} ${r.unitShortName || ''}` },
          { key: 'avgCost', header: 'Avg Cost', align: 'right', render: (r) => formatCurrency(String(r.avgCost ?? r.purchasePrice ?? 0), currency) },
          { key: 'stockValue', header: 'Cost Valuation', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(String(r.stockValue), currency)}</span> },
        ];
      case 'warehouse-stock':
        return [
          { key: 'warehouse_code', header: 'Code', render: (r) => <span className="font-mono text-xs">{String(r.warehouse_code)}</span> },
          { key: 'warehouse_name', header: 'Warehouse', render: (r) => <span className="font-medium text-ink">{String(r.warehouse_name)}</span> },
          { key: 'sku_count', header: 'Active SKUs', align: 'right', render: (r) => String(r.sku_count) },
          { key: 'total_units', header: 'On-Hand Units', align: 'right', render: (r) => String(r.total_units) },
          { key: 'in_transit_units', header: 'In-Transit', align: 'right', render: (r) => String(r.in_transit_units) },
          { key: 'cost_valuation', header: 'Cost Valuation', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(String(r.cost_valuation), currency)}</span> },
          { key: 'retail_valuation', header: 'Retail Valuation', align: 'right', render: (r) => formatCurrency(String(r.retail_valuation), currency) },
        ];
      case 'dead-stock':
        return [
          { key: 'sku', header: 'SKU', render: (r) => <span className="font-mono text-xs">{String(r.sku)}</span> },
          { key: 'name', header: 'Product', render: (r) => <span className="font-medium">{String(r.name)}</span> },
          { key: 'current_stock', header: 'Current Stock', align: 'right', render: (r) => String(r.current_stock) },
          { key: 'stock_value', header: 'Locked Capital', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(String(r.stock_value), currency)}</span> },
          { key: 'sold_last_n_days', header: `Sold (${days}d)`, align: 'right', render: (r) => String(r.sold_last_n_days) },
          { key: 'last_sold_date', header: 'Last Sold', render: (r) => (r.last_sold_date ? formatDate(String(r.last_sold_date)) : 'No sales in window') },
        ];
      case 'near-expiry':
        return [
          { key: 'sku', header: 'SKU', render: (r) => <span className="font-mono text-xs">{String(r.sku)}</span> },
          { key: 'productName', header: 'Product', render: (r) => <span className="font-medium">{String(r.productName)}</span> },
          { key: 'batchNumber', header: 'Batch #', render: (r) => <span className="font-mono text-xs">{String(r.batchNumber)}</span> },
          { key: 'warehouseName', header: 'Warehouse', render: (r) => String(r.warehouseName) },
          {
            key: 'expiryDate',
            header: 'Expiry Date',
            render: (r) => (
              <div className="flex items-center gap-2">
                <span>{formatDate(String(r.expiryDate))}</span>
                {Boolean(r.isExpired) && <Badge variant="danger">Expired</Badge>}
              </div>
            ),
          },
          { key: 'quantityAvailable', header: 'Available Qty', align: 'right', render: (r) => String(r.quantityAvailable) },
          { key: 'stockValue', header: 'At-Risk Value', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(String(r.stockValue), currency)}</span> },
        ];
      case 'tax-summary':
        return [
          {
            key: 'tax_rate',
            header: 'GST Slab',
            render: (r) => (Boolean(r.is_tax_exempt) ? 'Exempt (0%)' : `${Number(r.tax_rate).toFixed(2)}%`),
          },
          { key: 'taxable_amount', header: 'Taxable Sales', align: 'right', render: (r) => formatCurrency(String(r.taxable_amount), currency) },
          { key: 'cgst_amount', header: 'CGST', align: 'right', render: (r) => formatCurrency(String(r.cgst_amount), currency) },
          { key: 'sgst_amount', header: 'SGST', align: 'right', render: (r) => formatCurrency(String(r.sgst_amount), currency) },
          { key: 'igst_amount', header: 'IGST', align: 'right', render: (r) => formatCurrency(String(r.igst_amount), currency) },
          { key: 'total_tax', header: 'Output Tax', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(String(r.total_tax), currency)}</span> },
        ];
      case 'profit-loss':
        return [
          { key: 'categoryName', header: 'Expense Category', render: (r) => <span className="font-medium text-ink">{String(r.categoryName)}</span> },
          { key: 'total', header: 'Expense Amount', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(String(r.total), currency)}</span> },
        ];
      case 'payments':
        return [
          { key: 'paymentNumber', header: 'Receipt #', render: (r) => <span className="font-mono font-medium">{String(r.paymentNumber)}</span> },
          { key: 'paymentDate', header: 'Date', render: (r) => formatDate(String(r.paymentDate)) },
          { key: 'direction', header: 'Direction', render: (r) => <span className="capitalize">{String(r.direction)}</span> },
          { key: 'partyName', header: 'Party', render: (r) => String(r.partyName) },
          { key: 'paymentMethod', header: 'Method', render: (r) => <span className="uppercase text-xs">{String(r.paymentMethod).replace('_', ' ')}</span> },
          { key: 'amount', header: 'Amount', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(String(r.amount), currency)}</span> },
        ];
      case 'stock-movements':
        return [
          { key: 'createdAt', header: 'Date', render: (r) => formatDate(String(r.createdAt)) },
          { key: 'sku', header: 'SKU', render: (r) => <span className="font-mono text-xs">{String(r.sku)}</span> },
          { key: 'productName', header: 'Product', render: (r) => String(r.productName) },
          { key: 'warehouseName', header: 'Warehouse', render: (r) => <span className="text-xs">{String(r.warehouseName)}</span> },
          { key: 'movementType', header: 'Movement', render: (r) => <span className="capitalize text-xs">{String(r.movementType).replace(/_/g, ' ')}</span> },
          {
            key: 'quantityChange',
            header: 'Change',
            align: 'right',
            render: (r) => {
              const n = Number(r.quantityChange);
              return (
                <span className={n >= 0 ? 'text-status-success font-medium' : 'text-status-danger font-medium'}>
                  {n > 0 ? `+${r.quantityChange}` : String(r.quantityChange)}
                </span>
              );
            },
          },
          { key: 'newBalance', header: 'New Bal', align: 'right', render: (r) => String(r.newBalance) },
          { key: 'referenceNumber', header: 'Reference', render: (r) => <span className="font-mono text-xs">{String(r.referenceNumber ?? '—')}</span> },
        ];
    }
  };

  const summary = normalized.summary;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Business Intelligence"
        subtitle="Operational registers, GST tax liability, inventory valuation, and profit & loss metrics"
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer className="w-4 h-4 mr-1.5" />
              Print View
            </Button>
            <Button variant="primary" size="sm" onClick={handleExportCsv} isLoading={exporting}>
              <Download className="w-4 h-4 mr-1.5" />
              Export CSV
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-1.5 border-b border-line pb-3">
        {REPORT_TABS.map((item) => (
          <button
            key={item.id}
            onClick={() => {
              setTab(item.id);
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              tab === item.id
                ? 'bg-brand text-brand-on shadow-xs'
                : 'bg-surface text-ink-secondary border border-line hover:bg-canvas'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'visual' && <VisualAnalyticsTab />}

      {tab === 'sales' && summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Gross Billed Revenue" value={formatCurrency(String(summary.grossRevenue ?? 0), currency)} icon={IndianRupee} />
          <StatCard label="Net Revenue (Excl. Tax)" value={formatCurrency(String(summary.netRevenueExclTax ?? 0), currency)} icon={TrendingUp} />
          <StatCard label="Cash Received" value={formatCurrency(String(summary.cashReceived ?? 0), currency)} icon={FileSpreadsheet} tone="success" />
          <StatCard
            label="Estimated Gross Profit"
            value={formatCurrency(String(summary.estimatedGrossProfit ?? 0), currency)}
            subtext={`COGS: ${formatCurrency(String(summary.costOfGoodsSold ?? 0), currency)}`}
            icon={TrendingUp}
            tone="success"
          />
        </div>
      )}

      {tab === 'stock' && summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <StatCard label="Total Cost Stock Value" value={formatCurrency(String(summary.totalStockValue ?? 0), currency)} icon={Warehouse} />
          <StatCard label="Total Retail Value" value={formatCurrency(String(summary.totalRetailValue ?? 0), currency)} icon={TrendingUp} />
        </div>
      )}

      {tab === 'dead-stock' && summary && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="grid grid-cols-2 gap-4 flex-1 max-w-md">
            <StatCard label={`Zero Sales (${days}d)`} value={String(summary.deadCount ?? 0)} icon={AlertTriangle} tone="warning" />
            <StatCard label="Slow-Moving SKUs" value={String(summary.slowCount ?? 0)} icon={Warehouse} />
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant={deadView === 'dead' ? 'primary' : 'secondary'} onClick={() => setDeadView('dead')}>
              Dead Stock ({String(summary.deadCount ?? 0)})
            </Button>
            <Button size="sm" variant={deadView === 'slow' ? 'primary' : 'secondary'} onClick={() => setDeadView('slow')}>
              Slow Moving ({String(summary.slowCount ?? 0)})
            </Button>
          </div>
        </div>
      )}

      {tab === 'tax-summary' && summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Net Output GST (After Returns)"
            value={formatCurrency(String(summary.netOutputTax ?? 0), currency)}
            subtext={`CGST ${formatCurrency(String(summary.cgstOutput ?? 0), currency)} • SGST ${formatCurrency(String(summary.sgstOutput ?? 0), currency)} • IGST ${formatCurrency(String(summary.igstOutput ?? 0), currency)}`}
            icon={FileSpreadsheet}
          />
          <StatCard
            label="Net Input GST Credit"
            value={formatCurrency(String(summary.netInputTax ?? 0), currency)}
            subtext={`Taxable Purchases: ${formatCurrency(String(summary.taxablePurchases ?? 0), currency)}`}
            icon={IndianRupee}
          />
          <StatCard
            label="Taxable vs Exempt Sales"
            value={formatCurrency(String(summary.taxableSales ?? 0), currency)}
            subtext={`Exempt: ${formatCurrency(String(summary.exemptSales ?? 0), currency)}`}
            icon={TrendingUp}
          />
          <StatCard
            label="Estimated Net GST Payable"
            value={formatCurrency(String(summary.estimatedNetGstLiability ?? 0), currency)}
            subtext="Output GST minus Input Tax Credit"
            icon={IndianRupee}
            tone={Number(summary.estimatedNetGstLiability ?? 0) > 0 ? 'warning' : 'success'}
          />
        </div>
      )}

      {tab === 'profit-loss' && summary && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Net Revenue (Excl. Tax & Returns)"
              value={formatCurrency(String(summary.netRevenueAfterReturns ?? 0), currency)}
              subtext={`Returns: ${formatCurrency(String(summary.salesReturnsExclTax ?? 0), currency)}`}
              icon={TrendingUp}
            />
            <StatCard
              label="Cost of Goods Sold (COGS)"
              value={formatCurrency(String(summary.costOfGoodsSold ?? 0), currency)}
              subtext={`Gross Profit: ${formatCurrency(String(summary.grossProfit ?? 0), currency)}`}
              icon={Warehouse}
            />
            <StatCard
              label="Operating Expenses"
              value={formatCurrency(String(summary.operatingExpenses ?? 0), currency)}
              subtext={`Paid: ${formatCurrency(String(summary.expensesPaid ?? 0), currency)}`}
              icon={IndianRupee}
              tone="warning"
            />
            <StatCard
              label="Est. Net Operating Result"
              value={formatCurrency(String(summary.estimatedNetOperatingResult ?? 0), currency)}
              subtext={`Cash In: ${formatCurrency(String(summary.cashReceived ?? 0), currency)}`}
              icon={TrendingUp}
              tone={Number(summary.estimatedNetOperatingResult ?? 0) >= 0 ? 'success' : 'error'}
            />
          </div>
          {Boolean(summary.disclaimer) && (
            <p className="text-xs text-ink-muted bg-surface border border-line rounded-md px-3 py-2">
              {String(summary.disclaimer)}
            </p>
          )}
        </div>
      )}

      {tab !== 'visual' && (
      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={renderColumns()}
          data={normalized.items}
          rowKey={(r) =>
            String(
              r.id ??
                r.productId ??
                r.batchId ??
                r.warehouse_id ??
                r.customerKey ??
                r.categoryName ??
                `${r.tax_rate}-${r.taxable_amount}`,
            )
          }
          isLoading={reportQ.isLoading}
          search={activeMeta.hasSearch ? search : undefined}
          onSearchChange={
            activeMeta.hasSearch
              ? (v) => {
                  setSearch(v);
                  setPage(1);
                }
              : undefined
          }
          searchPlaceholder="Filter report rows..."
          pagination={normalized.pagination}
          onPageChange={setPage}
          emptyTitle={tab === 'profit-loss' ? 'No operating expenses recorded in range' : 'No data matching criteria'}
          filters={
            activeMeta.hasDateRange || activeMeta.hasDays ? (
              <div className="flex flex-wrap items-center gap-2">
                {activeMeta.hasDateRange && (
                  <>
                    <input
                      type="date"
                      value={fromDate}
                      onChange={(e) => {
                        setFromDate(e.target.value);
                        setPage(1);
                      }}
                      className="h-9 px-2.5 rounded-md border border-line-strong bg-surface text-ink text-xs"
                    />
                    <span className="text-xs text-ink-secondary">to</span>
                    <input
                      type="date"
                      value={toDate}
                      onChange={(e) => {
                        setToDate(e.target.value);
                        setPage(1);
                      }}
                      className="h-9 px-2.5 rounded-md border border-line-strong bg-surface text-ink text-xs"
                    />
                  </>
                )}
                {activeMeta.hasDays && (
                  <div className="w-40">
                    <Select
                      value={days}
                      onChange={(e) => {
                        setDays(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="15">15 Days Window</option>
                      <option value="30">30 Days Window</option>
                      <option value="45">45 Days Window</option>
                      <option value="60">60 Days Window</option>
                      <option value="90">90 Days Window</option>
                      <option value="180">180 Days Window</option>
                    </Select>
                  </div>
                )}
              </div>
            ) : undefined
          }
        />
      </Card>
      )}
    </div>
  );
}
