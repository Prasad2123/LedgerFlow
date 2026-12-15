import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Edit2, Eye, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { QuickAddSupplierModal } from '../../components/quick-add';
import { Button } from '../../components/ui/Button';
import { PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { ConfirmDialog } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient } from '../../services/apiClient';
import type { PaginatedData, Supplier } from '../../types/api';
import { formatCurrency } from '../../utils/format';

export function SuppliersPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [archiving, setArchiving] = useState<Supplier | null>(null);

  const suppliersQ = useQuery({
    queryKey: ['suppliers', activeOrg?.organizationId, page, search, status],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '15', status });
      if (search) params.set('search', search);
      return apiClient.get<PaginatedData<Supplier>>(`/suppliers?${params.toString()}`);
    },
  });

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    setModalOpen(true);
  };

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/suppliers/${id}`),
    onSuccess: () => {
      syncEntity(qc, 'suppliers', { businessId: activeOrg?.organizationId });
      showToast('success', 'Supplier archived');
      setArchiving(null);
    },
  });

  const columns: ColumnDef<Supplier>[] = [
    {
      key: 'name',
      header: 'Supplier',
      render: (s) => (
        <div>
          <Link to={`/contacts/suppliers/${s.id}`} className="font-medium text-brand hover:underline">
            {s.name}
          </Link>
          {s.contactPerson && <p className="text-xs text-ink-secondary">{s.contactPerson}</p>}
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Contact',
      render: (s) => (
        <div className="text-xs">
          <p>{s.phone || '-'}</p>
          <p className="text-ink-secondary">{s.email || ''}</p>
        </div>
      ),
    },
    { key: 'state', header: 'State', render: (s) => s.state || '-' },
    { key: 'gstin', header: 'GSTIN', render: (s) => s.gstin || '-' },
    {
      key: 'outstandingAmount',
      header: 'Payable',
      align: 'right',
      render: (s) => (
        <span className={Number(s.outstandingAmount ?? 0) > 0 ? 'font-medium text-status-warningText' : ''}>
          {formatCurrency(s.outstandingAmount ?? s.openingBalance, currency)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (s) => <StatusBadge status={s.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) => (
        <div className="flex items-center justify-end gap-1">
          <Link to={`/contacts/suppliers/${s.id}`} className="p-1.5 rounded text-ink-secondary hover:bg-surface-bg">
            <Eye className="h-4 w-4" />
          </Link>
          <button type="button" onClick={() => openEdit(s)} className="p-1.5 rounded text-ink-secondary hover:bg-surface-bg">
            <Edit2 className="h-4 w-4" />
          </button>
          {s.status === 'active' && (
            <button
              type="button"
              onClick={() => setArchiving(s)}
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
        title="Suppliers"
        subtitle="Manage vendors, purchase bills, and payables"
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Add Supplier
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={suppliersQ.data?.items ?? []}
        rowKey={(s) => s.id}
        isLoading={suppliersQ.isLoading}
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Search by supplier name, contact, or GSTIN..."
        pagination={suppliersQ.data?.pagination}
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

      <QuickAddSupplierModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        editing={editing}
      />

      <ConfirmDialog
        open={Boolean(archiving)}
        onClose={() => setArchiving(null)}
        onConfirm={() => archiving && archiveMutation.mutate(archiving.id)}
        title="Archive Supplier"
        message={`Archive "${archiving?.name}"?`}
        confirmLabel="Archive"
        isLoading={archiveMutation.isPending}
      />
    </div>
  );
}
