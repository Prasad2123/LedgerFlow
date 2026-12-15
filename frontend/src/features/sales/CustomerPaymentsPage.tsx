import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Printer } from 'lucide-react';
import { useState } from 'react';
import { QuickAddCustomerModal } from '../../components/quick-add';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatusBadge } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { WhatsAppShareButton } from '../../components/WhatsAppShareButton';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Customer, PaginatedData, PaymentRecord, SalesInvoice } from '../../types/api';
import { formatCurrency, formatDate, todayIso } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

interface TdsRow {
  entry: {
    id: string;
    entryNumber: string;
    entryDate: string;
    sectionCode: string;
    ratePercent: string;
    baseAmount: string;
    tdsAmount: string;
    certificateNumber: string | null;
  };
  customerName: string | null;
}

export function CustomerPaymentsPage() {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [tab, setTab] = useState<'receipts' | 'refunds' | 'tds'>('receipts');
  const [modalOpen, setModalOpen] = useState(false);
  const [custQuickOpen, setCustQuickOpen] = useState(false);
  const [custInitialName, setCustInitialName] = useState('');
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);

  const [customerId, setCustomerId] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState('');
  const [payDate, setPayDate] = useState(todayIso());
  const [method, setMethod] = useState<'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque'>('upi');
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');

  // TDS fields
  const [sectionCode, setSectionCode] = useState('194C');
  const [ratePercent, setRatePercent] = useState('2');
  const [baseAmount, setBaseAmount] = useState('');
  const [certNo, setCertNo] = useState('');

  const paymentsQ = useQuery({
    queryKey: ['customer-payments-list', tab, activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<PaginatedData<PaymentRecord>>(
        `/payments?limit=50&direction=${tab === 'refunds' ? 'outgoing' : 'incoming'}`,
      ),
    enabled: tab !== 'tds',
  });

  const tdsQ = useQuery({
    queryKey: ['tds-receivable', activeOrg?.organizationId],
    queryFn: () => apiClient.get<{ items: TdsRow[] }>('/payments/tds?direction=receivable'),
    enabled: tab === 'tds',
  });

  const customersQ = useQuery({
    queryKey: ['customers-cpay', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Customer>>('/customers?limit=100'),
    enabled: modalOpen,
  });

  const openInvQ = useQuery({
    queryKey: ['invoices-cpay', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<SalesInvoice>>('/sales/invoices?limit=50'),
    enabled: modalOpen && tab === 'receipts',
  });

  const savePaymentMutation = useMutation({
    mutationFn: () => {
      if (tab === 'tds') {
        return apiClient.post('/payments/tds', {
          direction: 'receivable',
          customerId: customerId || undefined,
          entryDate: payDate,
          sectionCode,
          ratePercent: Number(ratePercent),
          baseAmount: Number(baseAmount),
          certificateNumber: certNo || undefined,
          notes: notes || undefined,
        });
      }
      return apiClient.post('/payments', {
        partyType: 'customer',
        isRefund: tab === 'refunds',
        customerId: customerId || undefined,
        salesInvoiceId: tab === 'receipts' && invoiceId ? invoiceId : undefined,
        paymentDate: payDate,
        amount: Number(amount),
        paymentMethod: method,
        referenceNumber: refNo || undefined,
        notes: notes || undefined,
        idempotencyKey: `cust-${tab}-${Date.now()}`,
      });
    },
    onSuccess: () => {
      syncEntity(qc, 'payments', { businessId: activeOrg?.organizationId });
      showToast('success', 'Saved successfully');
      setModalOpen(false);
      setAmount('');
      setBaseAmount('');
      setRefNo('');
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  const customerRows = (paymentsQ.data?.items ?? []).filter((p) => p.partyType === 'customer');

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customer Receipts & Refunds"
        subtitle="Record incoming receipts, customer refunds, and TDS entries reflected in party ledgers"
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            {tab === 'receipts' ? 'Record Receipt' : tab === 'refunds' ? 'Issue Refund' : 'Record TDS Entry'}
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-line pb-2">
        {(
          [
            { id: 'receipts', label: 'Receipts' },
            { id: 'refunds', label: 'Customer Refunds' },
            { id: 'tds', label: 'TDS Entries' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              tab === t.id
                ? 'bg-brand text-white'
                : 'bg-surface border border-line text-ink hover:bg-surface-subtle'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab !== 'tds' ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-subtle border-b border-line text-left">
              <tr>
                <th className="px-4 py-3 font-medium">Voucher #</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Method</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {customerRows.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 font-medium">{p.paymentNumber}</td>
                  <td className="px-4 py-3">{formatDate(p.paymentDate)}</td>
                  <td className="px-4 py-3">{p.customerName || 'Walk-in'}</td>
                  <td className="px-4 py-3 uppercase text-xs">{p.paymentMethod.replace('_', ' ')}</td>
                  <td className="px-4 py-3"><StatusBadge status={p.direction} /></td>
                  <td className="px-4 py-3 text-right font-semibold">{formatCurrency(p.amount, currency)}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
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
                      <Button size="sm" variant="secondary" onClick={() => window.print()}>
                        <Printer className="h-3.5 w-3.5" />
                        Print
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {customerRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                    No customer {tab} recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-subtle border-b border-line text-left">
              <tr>
                <th className="px-4 py-3 font-medium">TDS #</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Section &amp; Rate</th>
                <th className="px-4 py-3 font-medium">Certificate</th>
                <th className="px-4 py-3 font-medium text-right">Base Amount</th>
                <th className="px-4 py-3 font-medium text-right">TDS Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(tdsQ.data?.items ?? []).map(({ entry: e, customerName }) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 font-medium">{e.entryNumber}</td>
                  <td className="px-4 py-3">{formatDate(e.entryDate)}</td>
                  <td className="px-4 py-3">{customerName || '-'}</td>
                  <td className="px-4 py-3">Sec {e.sectionCode} ({e.ratePercent}%)</td>
                  <td className="px-4 py-3">{e.certificateNumber || '-'}</td>
                  <td className="px-4 py-3 text-right">{formatCurrency(e.baseAmount, currency)}</td>
                  <td className="px-4 py-3 text-right font-semibold">{formatCurrency(e.tdsAmount, currency)}</td>
                </tr>
              ))}
              {(tdsQ.data?.items ?? []).length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                    No customer-deducted TDS entries recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={tab === 'receipts' ? 'Record Customer Receipt' : tab === 'refunds' ? 'Issue Customer Refund' : 'Record TDS Entry'}
      >
        <div className="space-y-3">
          <Select
            label="Customer"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            addNewLabel="Add New Customer"
            onAddNew={
              hasPermission('customers:manage')
                ? (q) => {
                    setCustInitialName(q);
                    setCustQuickOpen(true);
                  }
                : undefined
            }
          >
            <option value="">Select Customer...</option>
            {mergeCreated(customersQ.data?.items, extraCustomers).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>

          {tab === 'receipts' && (
            <Select label="Against Unpaid Invoice (Optional)" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}>
              <option value="">On-Account Receipt</option>
              {(openInvQ.data?.items ?? [])
                .filter((i) => Number(i.balanceDue) > 0)
                .map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} (Due: {formatCurrency(inv.balanceDue, currency)})
                  </option>
                ))}
            </Select>
          )}

          {tab !== 'tds' ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Input label="Date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
                <Input label="Amount" type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Select label="Method" value={method} onChange={(e) => setMethod(e.target.value as 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque')}>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cheque">Cheque</option>
                  <option value="card">Card</option>
                </Select>
                <Input label="Reference #" value={refNo} onChange={(e) => setRefNo(e.target.value)} />
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <Input label="Section" value={sectionCode} onChange={(e) => setSectionCode(e.target.value)} />
                <Input label="Rate (%)" type="number" step="0.1" value={ratePercent} onChange={(e) => setRatePercent(e.target.value)} />
                <Input label="Base Amount" type="number" step="0.01" value={baseAmount} onChange={(e) => setBaseAmount(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Input label="Date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
                <Input label="Certificate No." value={certNo} onChange={(e) => setCertNo(e.target.value)} />
              </div>
            </>
          )}

          <Input label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button isLoading={savePaymentMutation.isPending} onClick={() => savePaymentMutation.mutate()}>
              Save Entry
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
          setCustomerId(cust.id);
        }}
      />
    </div>
  );
}
