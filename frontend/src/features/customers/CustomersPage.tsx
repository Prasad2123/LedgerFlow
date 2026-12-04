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
import type { Customer, PaginatedData } from '../../types/api';
import { formatCurrency } from '../../utils/format';

const customerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required'),
  customerType: z.enum(['retail', 'wholesale', 'business', 'walk_in']).default('retail'),
  phone: z.string().trim().optional(),
  email: z.string().trim().email('Invalid email').optional().or(z.literal('')),
  billingAddress: z.string().trim().optional(),
  shippingAddress: z.string().trim().optional(),
  gstin: z.string().trim().toUpperCase().optional(),
  state: z.string().trim().optional(),
  pinCode: z.string().trim().optional(),
  openingBalance: z.coerce.number().min(0).default(0),
  creditLimit: z.coerce.number().min(0).default(0),
  paymentTerms: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

type CustomerForm = z.infer<typeof customerSchema>;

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

  const form = useForm<CustomerForm>({
    resolver: zodResolver(customerSchema),
    defaultValues: { customerType: 'retail', openingBalance: 0 },
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({
      name: '',
      customerType: 'retail',
      phone: '',
      email: '',
      billingAddress: '',
      shippingAddress: '',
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

  const openEdit = (c: Customer) => {
    setEditing(c);
    form.reset({
      name: c.name,
      customerType: (c.customerType as CustomerForm['customerType']) || 'retail',
      phone: c.phone || '',
      email: c.email || '',
      billingAddress: c.billingAddress || '',
      shippingAddress: c.shippingAddress || '',
      gstin: c.gstin || '',
      state: c.state || '',
      pinCode: c.pinCode || '',
      openingBalance: Number(c.openingBalance),
      creditLimit: Number(c.creditLimit ?? 0),
      paymentTerms: c.paymentTerms || 'Due on Receipt',
      notes: c.notes || '',
    });
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: (vals: CustomerForm) =>
      editing ? apiClient.put(`/customers/${editing.id}`, vals) : apiClient.post('/customers', vals),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      showToast('success', editing ? 'Customer updated' : 'Customer created');
      setModalOpen(false);
    },
    onError: (err) => {
      showToast('error', 'Failed to save customer', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/customers/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers'] });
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
          <p>{c.phone || '—'}</p>
          <p className="text-ink-secondary">{c.email || ''}</p>
        </div>
      ),
    },
    { key: 'state', header: 'State', render: (c) => c.state || '—' },
    { key: 'gstin', header: 'GSTIN', render: (c) => c.gstin || '—' },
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Customer' : 'Add Customer'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Customer Name"
              required
              error={form.formState.errors.name?.message}
              {...form.register('name')}
            />
            <Select label="Customer Type" {...form.register('customerType')}>
              <option value="retail">Retail</option>
              <option value="wholesale">Wholesale</option>
              <option value="business">Business (B2B)</option>
              <option value="walk_in">Walk-in</option>
            </Select>
            <Input label="Phone" {...form.register('phone')} />
            <Input label="Email" type="email" error={form.formState.errors.email?.message} {...form.register('email')} />
            <Input label="GSTIN" placeholder="29ABCDE1234F1Z5" {...form.register('gstin')} />
            <Input label="State" {...form.register('state')} />
            <Input label="PIN Code" {...form.register('pinCode')} />
            <Input label="Opening Balance" type="number" step="0.01" {...form.register('openingBalance')} />
            <Input label="Credit Limit" type="number" step="0.01" {...form.register('creditLimit')} />
            <Input label="Payment Terms" placeholder="Net 30 / Due on Receipt" {...form.register('paymentTerms')} />
          </div>
          <Textarea label="Billing Address" {...form.register('billingAddress')} />
          <Textarea label="Shipping Address" {...form.register('shippingAddress')} />
          <Textarea label="Notes" {...form.register('notes')} />
          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={saveMutation.isPending}>
              {editing ? 'Save Changes' : 'Create Customer'}
            </Button>
          </div>
        </form>
      </Modal>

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
