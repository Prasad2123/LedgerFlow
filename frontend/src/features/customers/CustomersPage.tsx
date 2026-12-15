import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Edit2, Eye, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { QuickAddCustomerModal } from '../../components/quick-add';
import { Button } from '../../components/ui/Button';
import { PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { ConfirmDialog } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient } from '../../services/apiClient';
import type { Customer, PaginatedData } from '../../types/api';
import { formatCurrency } from '../../utils/format';

export function CustomersPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [archiving, setArchiving] = useState<Customer | null>(null);

  const customersQ = useQuery({
    queryKey: ['customers', activeOrg?.organizationId, page, search, status],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '15', status });
      if (search) params.set('search', search);
      return apiClient.get<PaginatedData<Customer>>(`/customers?${params.toString()}`);
    },
  });

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setModalOpen(true);
  };

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/customers/${id}`),
    onSuccess: () => {
      syncEntity(qc, 'customers', { businessId: activeOrg?.organizationId });
      showToast('success', 'Customer archived');
      setArchiving(null);
    },
  });

  const columns: ColumnDef<Customer>[] = [
    {
      key: 'name',
      header: 'Customer',
      render: (c) => (
        <div>
          <Link to={`/contacts/customers/${c.id}`} className="font-medium text-brand hover:underline">
            {c.name}
          </Link>
          <p className="text-xs text-ink-secondary capitalize">{c.customerType.replace('_', ' ')}</p>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Contact',
      render: (c) => (
        <div className="text-xs">
          <p>{c.phone || '-'}</p>
          <p className="text-ink-secondary">{c.email || ''}</p>
        </div>
      ),
    },
    { key: 'state', header: 'State', render: (c) => c.state || '-' },
    { key: 'gstin', header: 'GSTIN', render: (c) => c.gstin || '-' },
    {
      key: 'outstandingAmount',
      header: 'Outstanding',
      align: 'right',
      render: (c) => (
        <span className={Number(c.outstandingAmount ?? 0) > 0 ? 'font-medium text-status-warningText' : ''}>
          {formatCurrency(c.outstandingAmount ?? c.openingBalance, currency)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (c) => <StatusBadge status={c.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) => (
        <div className="flex items-center justify-end gap-1">
          <Link to={`/contacts/customers/${c.id}`} className="p-1.5 rounded text-ink-secondary hover:bg-surface-bg">
            <Eye className="h-4 w-4" />
          </Link>
          <button type="button" onClick={() => openEdit(c)} className="p-1.5 rounded text-ink-secondary hover:bg-surface-bg">
            <Edit2 className="h-4 w-4" />
          </button>
          {c.status === 'active' && (
            <button
              type="button"
              onClick={() => setArchiving(c)}
              className="p-1.5 rounded text-ink-secondary hover:bg-status-errorBg hover:text-status-errorText"
            >
              <Archive className="h-4 w-4" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Customers"
        subtitle="Manage customer profiles, GSTIN details, and receivables"
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Add Customer
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={customersQ.data?.items ?? []}
        rowKey={(c) => c.id}
        isLoading={customersQ.isLoading}
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Search by name, phone, email, or GSTIN..."
        pagination={customersQ.data?.pagination}
        onPageChange={setPage}
        filters={
          <div className="w-36">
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
        }
      />

      <QuickAddCustomerModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editing={editing}
      />

      <ConfirmDialog
        open={Boolean(archiving)}
        onClose={() => setArchiving(null)}
        onConfirm={() => archiving && archiveMutation.mutate(archiving.id)}
        title="Archive Customer"
        message={`Archive "${archiving?.name}"?`}
        confirmLabel="Archive"
        isLoading={archiveMutation.isPending}
      />
    </div>
  );
}
