import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { QuickAddCustomerModal, QuickAddSupplierModal } from '../../components/quick-add';
import { Button } from '../../components/ui/Button';
import { PageHeader, StatusBadge } from '../../components/ui/Card';
import { DataTable, type ColumnDef } from '../../components/ui/DataTable';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { WhatsAppShareButton } from '../../components/WhatsAppShareButton';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Customer, PaginatedData, PaymentRecord, Supplier } from '../../types/api';
import { formatCurrency, formatDate, todayIso } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

export function PaymentsPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [direction, setDirection] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [custQuickOpen, setCustQuickOpen] = useState(false);
  const [custInitialName, setCustInitialName] = useState('');
  const [supQuickOpen, setSupQuickOpen] = useState(false);
  const [supInitialName, setSupInitialName] = useState('');
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [extraSuppliers, setExtraSuppliers] = useState<Supplier[]>([]);

  const [partyType, setPartyType] = useState<'customer' | 'supplier'>('customer');
  const [partyId, setPartyId] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIso());
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'upi' | 'card' | 'bank_transfer' | 'other'>('upi');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');

  const paymentsQ = useQuery({
    queryKey: ['payments', activeOrg?.organizationId, page, search, direction],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (search) params.set('search', search);
      if (direction) params.set('direction', direction);
      return apiClient.get<PaginatedData<PaymentRecord>>(`/payments?${params.toString()}`);
    },
  });

  const customersQ = useQuery({
    queryKey: ['customers-pay', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Customer>>('/customers?limit=100'),
    enabled: modalOpen && partyType === 'customer',
  });

  const suppliersQ = useQuery({
    queryKey: ['suppliers-pay', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Supplier>>('/suppliers?limit=100'),
    enabled: modalOpen && partyType === 'supplier',
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/payments', {
        partyType,
        customerId: partyType === 'customer' ? partyId : undefined,
        supplierId: partyType === 'supplier' ? partyId : undefined,
        paymentDate,
        amount: Number(amount),
        paymentMethod,
        referenceNumber: referenceNumber || undefined,
        notes: notes || undefined,
        idempotencyKey: `manual-pay-${Date.now()}`,
      }),
    onSuccess: () => {
      syncEntity(qc, 'payments', { businessId: activeOrg?.organizationId });
      showToast('success', 'Payment recorded');
      setModalOpen(false);
      setAmount('');
      setReferenceNumber('');
      setNotes('');
    },
    onError: (err) => {
      showToast('error', 'Failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const columns: ColumnDef<PaymentRecord>[] = [
    { key: 'paymentNumber', header: 'Payment #', render: (p) => <span className="font-medium">{p.paymentNumber}</span> },
    { key: 'paymentDate', header: 'Date', render: (p) => formatDate(p.paymentDate) },
    { key: 'direction', header: 'Type', render: (p) => <StatusBadge status={p.direction} /> },
    {
      key: 'party',
      header: 'Customer / Supplier',
      render: (p) => p.customerName || p.supplierName || 'Walk-in',
    },
    {
      key: 'paymentMethod',
      header: 'Method',
      render: (p) => <span className="uppercase text-xs">{p.paymentMethod.replace('_', ' ')}</span>,
    },
    { key: 'referenceNumber', header: 'Reference', render: (p) => p.referenceNumber || '-' },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (p) => <span className="font-medium">{formatCurrency(p.amount, currency)}</span>,
    },
    {
      key: 'share',
      header: 'Share',
      align: 'right',
      render: (p) =>
        p.partyType === 'customer' ? (
          <div className="flex justify-end">
            <WhatsAppShareButton
              compact
              variant="ghost"
              documentType="PAYMENT_RECEIPT"
              documentId={p.id}
              documentNumber={p.paymentNumber}
              customerName={p.customerName}
              customerPhone={p.customerPhone}
              totalAmount={p.amount}
              currency={currency}
            />
          </div>
        ) : null,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Payments"
        subtitle="Track incoming customer receipts and outgoing supplier payments"
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Record Payment
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={paymentsQ.data?.items ?? []}
        rowKey={(p) => p.id}
        isLoading={paymentsQ.isLoading}
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Search payment #, party, or reference..."
        pagination={paymentsQ.data?.pagination}
        onPageChange={setPage}
        filters={
          <div className="w-48">
            <Select
              size="sm"
              searchable={false}
              aria-label="Filter by payment direction"
              value={direction}
              onChange={(e) => {
                setDirection(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Payments</option>
              <option value="incoming">Incoming (Receipts)</option>
              <option value="outgoing">Outgoing (Payouts)</option>
            </Select>
          </div>
        }
      />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Record Payment">
        <div className="space-y-4">
          <Select
            label="Party Type"
            value={partyType}
            onChange={(e) => {
              setPartyType(e.target.value as 'customer' | 'supplier');
              setPartyId('');
            }}
          >
            <option value="customer">Customer Receipt (Incoming)</option>
            <option value="supplier">Supplier Payment (Outgoing)</option>
          </Select>

          <Select
            label={partyType === 'customer' ? 'Customer' : 'Supplier'}
            required
            value={partyId}
            onChange={(e) => setPartyId(e.target.value)}
            addNewLabel={partyType === 'customer' ? 'Add New Customer' : 'Add New Supplier'}
            onAddNew={
              partyType === 'customer'
                ? hasPermission('customers:manage')
                  ? (q) => {
                      setCustInitialName(q);
                      setCustQuickOpen(true);
                    }
                  : undefined
                : hasPermission('suppliers:manage')
                  ? (q) => {
                      setSupInitialName(q);
                      setSupQuickOpen(true);
                    }
                  : undefined
            }
          >
            <option value="">Select...</option>
            {partyType === 'customer'
              ? mergeCreated(customersQ.data?.items, extraCustomers).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              : mergeCreated(suppliersQ.data?.items, extraSuppliers).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
          </Select>

          <div className="grid grid-cols-2 gap-3">
            <Input label="Date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
            <Input
              label="Amount"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          <Select
            label="Payment Method"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
          >
            <option value="upi">UPI</option>
            <option value="cash">Cash</option>
            <option value="card">Card</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="other">Other</option>
          </Select>

          <Input label="Reference #" value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} />
          <Input label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => createMutation.mutate()} isLoading={createMutation.isPending}>
              Save Payment
            </Button>
          </div>
        </div>
      </Modal>

      <QuickAddCustomerModal
        open={custQuickOpen}
        onClose={() => setCustQuickOpen(false)}
        initialName={custInitialName}
        onCreated={(cust) => {
          setExtraCustomers((p) => [...p, cust]);
          setPartyId(cust.id);
        }}
      />
      <QuickAddSupplierModal
        open={supQuickOpen}
        onClose={() => setSupQuickOpen(false)}
        initialName={supInitialName}
        onCreated={(sup) => {
          setExtraSuppliers((p) => [...p, sup]);
          setPartyId(sup.id);
        }}
      />
    </div>
  );
}
