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
import type { PaginatedData, Supplier } from '../../types/api';
import { formatCurrency } from '../../utils/format';

const supplierSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required'),
  contactPerson: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  email: z.string().trim().email('Invalid email').optional().or(z.literal('')),
  address: z.string().trim().optional(),
  gstin: z.string().trim().toUpperCase().optional(),
  state: z.string().trim().optional(),
  pinCode: z.string().trim().optional(),
  openingBalance: z.coerce.number().min(0).default(0),
  creditLimit: z.coerce.number().min(0).default(0),
  paymentTerms: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

type SupplierForm = z.infer<typeof supplierSchema>;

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

  const form = useForm<SupplierForm>({
    resolver: zodResolver(supplierSchema),
    defaultValues: { openingBalance: 0 },
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({
      name: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
      gstin: '',
      state: activeOrg?.state || '',
      pinCode: '',
      openingBalance: 0,
      creditLimit: 0,
      paymentTerms: 'Due on Receipt',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (s: Supplier) => {
    setEditing(s);
    form.reset({
      name: s.name,
      contactPerson: s.contactPerson || '',
      phone: s.phone || '',
      email: s.email || '',
      address: s.address || '',
      gstin: s.gstin || '',
      state: s.state || '',
      pinCode: s.pinCode || '',
      openingBalance: Number(s.openingBalance),
      creditLimit: Number(s.creditLimit ?? 0),
      paymentTerms: s.paymentTerms || 'Due on Receipt',
      notes: s.notes || '',
    });
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: (vals: SupplierForm) =>
      editing ? apiClient.put(`/suppliers/${editing.id}`, vals) : apiClient.post('/suppliers', vals),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      showToast('success', editing ? 'Supplier updated' : 'Supplier created');
      setModalOpen(false);
    },
    onError: (err) => {
      showToast('error', 'Failed to save supplier', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/suppliers/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['suppliers'] });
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
          <p>{s.phone || '—'}</p>
          <p className="text-ink-secondary">{s.email || ''}</p>
        </div>
      ),
    },
    { key: 'state', header: 'State', render: (s) => s.state || '—' },
    { key: 'gstin', header: 'GSTIN', render: (s) => s.gstin || '—' },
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Supplier' : 'Add Supplier'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Supplier Name"
              required
              error={form.formState.errors.name?.message}
              {...form.register('name')}
            />
            <Input label="Contact Person" {...form.register('contactPerson')} />
            <Input label="Phone" {...form.register('phone')} />
            <Input label="Email" type="email" error={form.formState.errors.email?.message} {...form.register('email')} />
            <Input label="GSTIN" {...form.register('gstin')} />
            <Input label="State" {...form.register('state')} />
            <Input label="PIN Code" {...form.register('pinCode')} />
            <Input label="Opening Balance" type="number" step="0.01" {...form.register('openingBalance')} />
            <Input label="Credit Limit" type="number" step="0.01" {...form.register('creditLimit')} />
            <Input label="Payment Terms" placeholder="Net 30 / Due on Receipt" {...form.register('paymentTerms')} />
          </div>
          <Textarea label="Address" {...form.register('address')} />
          <Textarea label="Notes" {...form.register('notes')} />
          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editing ? 'Save Changes' : 'Create Supplier'}
            </Button>
          </div>
        </form>
      </Modal>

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
