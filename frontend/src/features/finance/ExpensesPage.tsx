import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, IndianRupee, Plus, Receipt, XCircle } from 'lucide-react';
import { useState } from 'react';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatCard } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Expense, ExpenseCategory, PaginatedData } from '../../types/api';
import { formatCurrency, formatDate } from '../../utils/format';

interface ExpenseSummaryResponse {
  totalAmount: string;
  totalPaid: string;
  byCategory: Array<{
    categoryId: string;
    categoryName: string;
    totalAmount: string;
    paidAmount: string;
    count: number;
  }>;
}

export function ExpensesPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const canManage = hasPermission('expenses:manage');
  const canApprove = hasPermission('approvals:manage');
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryOpen, setCategoryOpen] = useState(false);

  const [form, setForm] = useState({
    categoryId: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    vendorName: '',
    title: '',
    amount: '',
    paymentMethod: 'bank_transfer' as 'cash' | 'upi' | 'card' | 'bank_transfer' | 'other',
    referenceNumber: '',
    status: 'paid' as 'draft' | 'approved' | 'paid',
    submitForApproval: false,
  });

  const categoriesQ = useQuery({
    queryKey: ['expense-categories'],
    queryFn: () => apiClient.get<ExpenseCategory[]>('/expenses/categories'),
  });

  const summaryQ = useQuery({
    queryKey: ['expenses-summary'],
    queryFn: () => apiClient.get<ExpenseSummaryResponse>('/expenses/summary'),
  });

  const listQ = useQuery({
    queryKey: ['expenses', page, search, statusFilter, categoryFilter],
    queryFn: () => {
      const p = new URLSearchParams({ page: String(page), limit: '15' });
      if (search) p.set('search', search);
      if (statusFilter) p.set('status', statusFilter);
      if (categoryFilter) p.set('categoryId', categoryFilter);
      return apiClient.get<PaginatedData<Expense>>(`/expenses?${p.toString()}`);
    },
  });

  const createCategoryMutation = useMutation({
    mutationFn: () => apiClient.post('/expenses/categories', { name: newCategoryName }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['expense-categories'] });
      setNewCategoryName('');
      setCategoryOpen(false);
      showToast('success', 'Expense category added');
    },
    onError: (err) => {
      showToast('error', 'Failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const createExpenseMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/expenses', {
        ...form,
        amount: Number(form.amount),
        vendorName: form.vendorName || undefined,
        referenceNumber: form.referenceNumber || undefined,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['expenses'] });
      qc.invalidateQueries({ queryKey: ['expenses-summary'] });
      qc.invalidateQueries({ queryKey: ['approvals'] });
      setCreateOpen(false);
      setForm((p) => ({ ...p, vendorName: '', title: '', amount: '', referenceNumber: '', submitForApproval: false }));
      showToast('success', 'Expense recorded');
    },
    onError: (err) => {
      showToast('error', 'Failed to save expense', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'approve' | 'pay' | 'cancel' }) =>
      apiClient.post(`/expenses/${id}/${action}`, {}),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ['expenses'] });
      qc.invalidateQueries({ queryKey: ['expenses-summary'] });
      showToast('success', `Expense ${vars.action}d`);
    },
    onError: (err) => {
      showToast('error', 'Action failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const columns: ColumnDef<Expense>[] = [
    { key: 'expenseNumber', header: 'Expense #', render: (e) => <span className="font-mono font-medium">{e.expenseNumber}</span> },
    { key: 'expenseDate', header: 'Date', render: (e) => formatDate(e.expenseDate) },
    { key: 'categoryName', header: 'Category', render: (e) => <span className="text-xs font-medium">{e.categoryName}</span> },
    {
      key: 'title',
      header: 'Description / Vendor',
      render: (e) => (
        <div>
          <p className="font-medium text-ink">{e.title}</p>
          {e.vendorName && <p className="text-xs text-ink-muted">{e.vendorName}</p>}
        </div>
      ),
    },
    { key: 'amount', header: 'Amount', align: 'right', render: (e) => <span className="font-semibold">{formatCurrency(e.amount, currency)}</span> },
    { key: 'status', header: 'Status', render: (e) => <StatusBadge status={e.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (e) => (
        <div className="flex justify-end gap-1">
          {canApprove && ['draft', 'pending_approval'].includes(e.status) && (
            <Button size="sm" variant="secondary" onClick={() => actionMutation.mutate({ id: e.id, action: 'approve' })}>
              <Check className="w-3.5 h-3.5 mr-1" />
              Approve
            </Button>
          )}
          {canManage && ['draft', 'approved'].includes(e.status) && (
            <Button size="sm" variant="primary" onClick={() => actionMutation.mutate({ id: e.id, action: 'pay' })}>
              Mark Paid
            </Button>
          )}
          {canManage && ['draft', 'pending_approval', 'approved'].includes(e.status) && (
            <Button size="sm" variant="ghost" onClick={() => actionMutation.mutate({ id: e.id, action: 'cancel' })}>
              <XCircle className="w-3.5 h-3.5 text-status-danger" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const categories = categoriesQ.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Operating Expenses"
        subtitle="Track overheads, rent, utilities, transport, and salaries for operating profit visibility"
        actions={
          canManage ? (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setCategoryOpen(true)}>
                + Category
              </Button>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="w-4 h-4 mr-1.5" />
                Record Expense
              </Button>
            </div>
          ) : undefined
        }
      />

      {summaryQ.data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard
            label="Total Recorded Expenses"
            value={formatCurrency(summaryQ.data.totalAmount, currency)}
            icon={IndianRupee}
          />
          <StatCard
            label="Total Paid Out"
            value={formatCurrency(summaryQ.data.totalPaid, currency)}
            icon={Receipt}
            tone="success"
          />
          <StatCard
            label="Top Spend Category"
            value={summaryQ.data.byCategory[0]?.categoryName ?? '—'}
            subtext={
              summaryQ.data.byCategory[0]
                ? formatCurrency(summaryQ.data.byCategory[0].totalAmount, currency)
                : 'No expenses recorded'
            }
            icon={Receipt}
          />
        </div>
      )}

      <Card className="p-0 overflow-hidden">
        <DataTable
          columns={columns}
          data={listQ.data?.items ?? []}
          rowKey={(e) => e.id}
          isLoading={listQ.isLoading}
          search={search}
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          searchPlaceholder="Search expense #, description, or vendor..."
          pagination={listQ.data?.pagination}
          onPageChange={setPage}
          filters={
            <div className="flex flex-wrap gap-2">
              <div className="w-44">
                <Select
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="w-40">
                <Select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All Statuses</option>
                  <option value="draft">Draft</option>
                  <option value="pending_approval">Pending Approval</option>
                  <option value="approved">Approved</option>
                  <option value="paid">Paid</option>
                  <option value="cancelled">Cancelled</option>
                </Select>
              </div>
            </div>
          }
        />
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Record Operating Expense">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createExpenseMutation.mutate();
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Category"
              required
              value={form.categoryId}
              onChange={(e) => setForm((p) => ({ ...p, categoryId: e.target.value }))}
            >
              <option value="">Select category...</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Input
              label="Expense Date"
              type="date"
              required
              value={form.expenseDate}
              onChange={(e) => setForm((p) => ({ ...p, expenseDate: e.target.value }))}
            />
          </div>
          <Input
            label="Title / Description"
            required
            placeholder="e.g. Warehouse electricity bill"
            value={form.title}
            onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Amount"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={form.amount}
              onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
            />
            <Input
              label="Vendor / Payee"
              value={form.vendorName}
              onChange={(e) => setForm((p) => ({ ...p, vendorName: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Payment Method"
              value={form.paymentMethod}
              onChange={(e) =>
                setForm((p) => ({ ...p, paymentMethod: e.target.value as typeof form.paymentMethod }))
              }
            >
              <option value="bank_transfer">Bank Transfer</option>
              <option value="upi">UPI</option>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="other">Other</option>
            </Select>
            <Select
              label="Initial Status"
              disabled={form.submitForApproval}
              value={form.status}
              onChange={(e) =>
                setForm((p) => ({ ...p, status: e.target.value as typeof form.status }))
              }
            >
              <option value="paid">Paid Immediately</option>
              <option value="approved">Approved (Unpaid)</option>
              <option value="draft">Draft</option>
            </Select>
          </div>
          <Input
            label="Reference / Voucher #"
            value={form.referenceNumber}
            onChange={(e) => setForm((p) => ({ ...p, referenceNumber: e.target.value }))}
          />
          <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={form.submitForApproval}
              onChange={(e) => setForm((p) => ({ ...p, submitForApproval: e.target.checked }))}
            />
            Submit to Approval Queue before payment
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createExpenseMutation.isPending}>
              Save Expense
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={categoryOpen} onClose={() => setCategoryOpen(false)} title="New Expense Category">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            createCategoryMutation.mutate();
          }}
        >
          <Input
            label="Category Name"
            required
            placeholder="e.g. Packaging Materials"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCategoryOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={createCategoryMutation.isPending}>
              Add Category
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
