import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Clock, IndianRupee } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatCard } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { useAuth } from '../../providers/AuthProvider';
import { apiClient } from '../../services/apiClient';
import { formatCurrency, formatDate } from '../../utils/format';

interface AgeingSummary {
  current: string;
  days1To30: string;
  days31To60: string;
  days61To90: string;
  days90Plus: string;
  total: string;
  overdueCount: number;
}

interface ReceivableRow {
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  customerId: string | null;
  customerName: string;
  grandTotal: string;
  balanceDue: string;
  daysOverdue: number;
  isPastDue: boolean;
}

interface PayableRow {
  purchaseId: string;
  purchaseNumber: string;
  purchaseDate: string;
  dueDate: string | null;
  supplierId: string;
  supplierName: string;
  grandTotal: string;
  balanceDue: string;
  daysOverdue: number;
  isPastDue: boolean;
}

export function AgeingPage() {
  const { activeOrg } = useAuth();
  const currency = activeOrg?.currency || 'INR';
  const [tab, setTab] = useState<'receivables' | 'payables'>('receivables');

  const arQ = useQuery({
    queryKey: ['ageing-receivables'],
    enabled: tab === 'receivables',
    queryFn: () => apiClient.get<{ summary: AgeingSummary; invoices: ReceivableRow[] }>('/customers/ageing'),
  });

  const apQ = useQuery({
    queryKey: ['ageing-payables'],
    enabled: tab === 'payables',
    queryFn: () => apiClient.get<{ summary: AgeingSummary; purchases: PayableRow[] }>('/suppliers/ageing'),
  });

  const summary = tab === 'receivables' ? arQ.data?.summary : apQ.data?.summary;

  const arCols: ColumnDef<ReceivableRow>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice #',
      render: (r) => (
        <Link to={`/sales/invoices/${r.invoiceId}`} className="font-mono font-medium text-brand hover:underline">
          {r.invoiceNumber}
        </Link>
      ),
    },
    { key: 'customerName', header: 'Customer', render: (r) => r.customerName },
    { key: 'dueDate', header: 'Due Date', render: (r) => (r.dueDate ? formatDate(r.dueDate) : formatDate(r.invoiceDate)) },
    {
      key: 'daysOverdue',
      header: 'Ageing Status',
      render: (r) =>
        r.isPastDue && r.daysOverdue > 0 ? (
          <Badge variant="danger">{r.daysOverdue}d overdue</Badge>
        ) : (
          <Badge variant="success">Current</Badge>
        ),
    },
    { key: 'grandTotal', header: 'Invoice Total', align: 'right', render: (r) => formatCurrency(r.grandTotal, currency) },
    { key: 'balanceDue', header: 'Balance Due', align: 'right', render: (r) => <span className="font-semibold">{formatCurrency(r.balanceDue, currency)}</span> },
  ];

  const apCols: ColumnDef<PayableRow>[] = [
    {
      key: 'purchaseNumber',
      header: 'Bill #',
      render: (p) => (
        <Link to={`/purchases/${p.purchaseId}`} className="font-mono font-medium text-brand hover:underline">
          {p.purchaseNumber}
        </Link>
      ),
    },
    { key: 'supplierName', header: 'Supplier', render: (p) => p.supplierName },
    { key: 'dueDate', header: 'Due Date', render: (p) => (p.dueDate ? formatDate(p.dueDate) : formatDate(p.purchaseDate)) },
    {
      key: 'daysOverdue',
      header: 'Ageing Status',
      render: (p) =>
        p.isPastDue && p.daysOverdue > 0 ? (
          <Badge variant="danger">{p.daysOverdue}d overdue</Badge>
        ) : (
          <Badge variant="success">Current</Badge>
        ),
    },
    { key: 'grandTotal', header: 'Bill Total', align: 'right', render: (p) => formatCurrency(p.grandTotal, currency) },
    { key: 'balanceDue', header: 'Payable Due', align: 'right', render: (p) => <span className="font-semibold">{formatCurrency(p.balanceDue, currency)}</span> },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Receivables & Payables Ageing"
        subtitle="Track overdue customer invoices and upcoming supplier bill dues across ageing buckets"
      />

      <div className="flex gap-2 border-b border-line pb-2">
        <Button size="sm" variant={tab === 'receivables' ? 'primary' : 'secondary'} onClick={() => setTab('receivables')}>
          Accounts Receivable (Customers)
        </Button>
        <Button size="sm" variant={tab === 'payables' ? 'primary' : 'secondary'} onClick={() => setTab('payables')}>
          Accounts Payable (Suppliers)
        </Button>
      </div>

      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatCard label="Total Open" value={formatCurrency(summary.total, currency)} icon={IndianRupee} />
          <StatCard label="Current" value={formatCurrency(summary.current, currency)} icon={Clock} tone="success" />
          <StatCard label="1–30 Days" value={formatCurrency(summary.days1To30, currency)} icon={Clock} />
          <StatCard label="31–60 Days" value={formatCurrency(summary.days31To60, currency)} icon={AlertCircle} tone="warning" />
          <StatCard label="61–90 Days" value={formatCurrency(summary.days61To90, currency)} icon={AlertCircle} tone="warning" />
          <StatCard
            label="90+ Days"
            value={formatCurrency(summary.days90Plus, currency)}
            subtext={`${summary.overdueCount} overdue docs`}
            icon={AlertCircle}
            tone={Number(summary.days90Plus) > 0 ? 'error' : 'default'}
          />
        </div>
      )}

      <Card className="p-0 overflow-hidden">
        {tab === 'receivables' ? (
          <DataTable
            columns={arCols}
            data={arQ.data?.invoices ?? []}
            rowKey={(r) => r.invoiceId}
            isLoading={arQ.isLoading}
            emptyTitle="No open customer receivables"
          />
        ) : (
          <DataTable
            columns={apCols}
            data={apQ.data?.purchases ?? []}
            rowKey={(p) => p.purchaseId}
            isLoading={apQ.isLoading}
            emptyTitle="No open supplier payables"
          />
        )}
      </Card>
    </div>
  );
}
