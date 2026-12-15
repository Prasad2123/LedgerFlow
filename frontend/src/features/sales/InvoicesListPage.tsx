import { useQuery } from '@tanstack/react-query';
import { FilePlus2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Select } from '../../components/ui/Select';
import { WhatsAppShareButton } from '../../components/WhatsAppShareButton';
import { useAuth } from '../../providers/AuthProvider';
import { apiClient } from '../../services/apiClient';
import type { PaginatedData, SalesInvoice } from '../../types/api';
import { formatCurrency, formatDate } from '../../utils/format';

export function InvoicesListPage() {
  const { activeOrg, hasPermission } = useAuth();
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');

  const invoicesQ = useQuery({
    queryKey: ['sales-invoices', activeOrg?.organizationId, page, search, status],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '15', status });
      if (search) params.set('search', search);
      return apiClient.get<PaginatedData<SalesInvoice>>(`/sales/invoices?${params.toString()}`);
    },
  });

  const columns: ColumnDef<SalesInvoice>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice #',
      render: (inv) => (
        <Link to={`/sales/invoices/${inv.id}`} className="font-medium text-brand hover:underline">
          {inv.invoiceNumber}
        </Link>
      ),
    },
    { key: 'invoiceDate', header: 'Date', render: (inv) => formatDate(inv.invoiceDate) },
    {
      key: 'customerNameSnapshot',
      header: 'Customer',
      render: (inv) => (
        <div>
          <p className="font-medium">{inv.customerNameSnapshot}</p>
          {inv.customerPhoneSnapshot && (
            <p className="text-xs text-ink-secondary">{inv.customerPhoneSnapshot}</p>
          )}
        </div>
      ),
    },
    {
      key: 'grandTotal',
      header: 'Total',
      align: 'right',
      render: (inv) => formatCurrency(inv.grandTotal, currency),
    },
    {
      key: 'paidAmount',
      header: 'Paid',
      align: 'right',
      render: (inv) => formatCurrency(inv.paidAmount, currency),
    },
    {
      key: 'balanceDue',
      header: 'Balance Due',
      align: 'right',
      render: (inv) => (
        <span className={Number(inv.balanceDue) > 0 ? 'font-medium text-status-warningText' : ''}>
          {formatCurrency(inv.balanceDue, currency)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (inv) => <StatusBadge status={inv.status} /> },
    {
      key: 'actions',
      header: 'Share',
      align: 'right',
      render: (inv) => (
        <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          <WhatsAppShareButton
            compact
            variant="ghost"
            documentType="INVOICE"
            documentId={inv.id}
            documentNumber={inv.invoiceNumber}
            customerName={inv.customerNameSnapshot}
            customerPhone={inv.customerPhoneSnapshot}
            totalAmount={inv.grandTotal}
            balanceDue={inv.balanceDue}
            currency={currency}
          />
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Sales Invoices"
        subtitle="Manage bills, GST invoices, and customer payment statuses"
        actions={
          hasPermission('sales:create') && (
            <Link to="/sales/new">
              <Button>
                <FilePlus2 className="h-4 w-4" />
                Create Invoice
              </Button>
            </Link>
          )
        }
      />

      <DataTable
        columns={columns}
        data={invoicesQ.data?.items ?? []}
        rowKey={(i) => i.id}
        isLoading={invoicesQ.isLoading}
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Search invoice #, customer name, or phone..."
        pagination={invoicesQ.data?.pagination}
        onPageChange={setPage}
        filters={
          <div className="w-44">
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
              <option value="finalized">Finalized (Unpaid)</option>
              <option value="partially_paid">Partially Paid</option>
              <option value="paid">Paid</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>
        }
      />
    </div>
  );
}
