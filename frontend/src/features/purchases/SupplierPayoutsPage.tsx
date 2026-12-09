import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { QuickAddSupplierModal } from '../../components/quick-add';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatusBadge } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { PaginatedData, PaymentRecord, Purchase, Supplier } from '../../types/api';
import { formatCurrency, formatDate, todayIso } from '../../utils/format';
import { mergeCreated } from '../../utils/queryInvalidation';

export function SupplierPayoutsPage({ initialMode = 'payouts' }: { initialMode?: 'payouts' | 'refunds' }) {
  const { activeOrg, hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [tab, setTab] = useState<'payouts' | 'refunds'>(initialMode);
  const [modalOpen, setModalOpen] = useState(false);
  const [supQuickOpen, setSupQuickOpen] = useState(false);
  const [supInitialName, setSupInitialName] = useState('');
  const [extraSuppliers, setExtraSuppliers] = useState<Supplier[]>([]);

  const [supplierId, setSupplierId] = useState('');
  const [purchaseId, setPurchaseId] = useState('');
  const [payDate, setPayDate] = useState(todayIso());
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'bank_transfer' | 'upi' | 'cheque' | 'card'>('bank_transfer');
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');

  const paymentsQ = useQuery({
    queryKey: ['supplier-payments-list', tab, activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<PaginatedData<PaymentRecord>>(
        `/payments?limit=50&direction=${tab === 'payouts' ? 'outgoing' : 'incoming'}`,
      ),
  });

  const suppliersQ = useQuery({
    queryKey: ['suppliers-payouts', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Supplier>>('/suppliers?limit=100'),
    enabled: modalOpen,
  });

  const billsQ = useQuery({
    queryKey: ['purchases-payouts', activeOrg?.organizationId],
    queryFn: () => apiClient.get<PaginatedData<Purchase>>('/purchases?limit=50'),
    enabled: modalOpen && tab === 'payouts',
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/payments', {
        partyType: 'supplier',
        isRefund: tab === 'refunds',
        supplierId: supplierId || undefined,
        purchaseId: tab === 'payouts' && purchaseId ? purchaseId : undefined,
        paymentDate: payDate,
        amount: Number(amount),
        paymentMethod: method,
        referenceNumber: refNo || undefined,
        notes: notes || undefined,
        idempotencyKey: `sup-${tab}-${Date.now()}`,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['supplier-payments-list'] });
      qc.invalidateQueries({ queryKey: ['purchases-payouts'] });
      showToast('success', tab === 'payouts' ? 'Supplier payout recorded' : 'Supplier refund recorded');
      setModalOpen(false);
      setAmount('');
      setRefNo('');
    },
    onError: (e) => showToast('error', 'Failed', e instanceof ApiClientError ? e.message : undefined),
  });

  const rows = (paymentsQ.data?.items ?? []).filter((p) => p.partyType === 'supplier');
  const unpaidBills = (billsQ.data?.items ?? []).filter(
    (b) => Number(b.balanceDue) > 0 && b.status !== 'draft' && b.status !== 'cancelled',
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title={tab === 'payouts' ? 'Supplier Payouts' : 'Supplier Refunds'}
        subtitle="Settle supplier purchase bills or record refunds received from returned stock"
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            {tab === 'payouts' ? 'Record Supplier Payout' : 'Record Supplier Refund'}
          </Button>
        }
      />

      <div className="flex gap-2 border-b border-line pb-2">
        <button
          type="button"
          onClick={() => setTab('payouts')}
          className={`px-4 py-2 rounded-md text-sm font-medium ${
            tab === 'payouts' ? 'bg-brand text-white' : 'bg-surface border border-line text-ink'
          }`}
        >
          Supplier Payouts
        </button>
        <button
          type="button"
          onClick={() => setTab('refunds')}
          className={`px-4 py-2 rounded-md text-sm font-medium ${
            tab === 'refunds' ? 'bg-brand text-white' : 'bg-surface border border-line text-ink'
          }`}
        >
          Supplier Refunds
        </button>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-surface-subtle border-b border-line text-left">
            <tr>
              <th className="px-4 py-3 font-medium">Voucher #</th>
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Supplier</th>
              <th className="px-4 py-3 font-medium">Mode</th>
              <th className="px-4 py-3 font-medium">Reference</th>
              <th className="px-4 py-3 font-medium">Direction</th>
              <th className="px-4 py-3 font-medium text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 font-medium">{r.paymentNumber}</td>
                <td className="px-4 py-3">{formatDate(r.paymentDate)}</td>
                <td className="px-4 py-3">{r.supplierName || '—'}</td>
                <td className="px-4 py-3 uppercase text-xs">{r.paymentMethod.replace('_', ' ')}</td>
                <td className="px-4 py-3">{r.referenceNumber || '—'}</td>
                <td className="px-4 py-3"><StatusBadge status={r.direction} /></td>
                <td className="px-4 py-3 text-right font-semibold">{formatCurrency(r.amount, currency)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                  No supplier {tab} recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={tab === 'payouts' ? 'Record Supplier Payout' : 'Record Supplier Refund'}
      >
        <div className="space-y-3">
          {tab === 'payouts' && (
            <Select
              label="Allocate to Unpaid Purchase Bill (Optional)"
              value={purchaseId}
              onChange={(e) => {
                const pid = e.target.value;
                setPurchaseId(pid);
                const bill = unpaidBills.find((b) => b.id === pid);
                if (bill) {
                  setSupplierId(bill.supplierId);
                  setAmount(bill.balanceDue);
                }
              }}
            >
              <option value="">On-Account Payout</option>
              {unpaidBills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.purchaseNumber} · {b.supplierNameSnapshot} (Due: {formatCurrency(b.balanceDue, currency)})
                </option>
              ))}
            </Select>
          )}
          <Select
            label="Supplier"
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            addNewLabel="Add New Supplier"
            onAddNew={
              hasPermission('suppliers:manage')
                ? (q) => {
                    setSupInitialName(q);
                    setSupQuickOpen(true);
                  }
                : undefined
            }
          >
            <option value="">Select Supplier...</option>
            {mergeCreated(suppliersQ.data?.items, extraSuppliers).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            <Input label="Amount" type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Method"
              value={method}
              onChange={(e) => setMethod(e.target.value as 'cash' | 'bank_transfer' | 'upi' | 'cheque' | 'card')}
            >
              <option value="bank_transfer">Bank Transfer</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="cheque">Cheque</option>
              <option value="card">Card</option>
            </Select>
            <Input label="Cheque / Ref #" value={refNo} onChange={(e) => setRefNo(e.target.value)} />
          </div>
          <Input label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button isLoading={createMutation.isPending} onClick={() => createMutation.mutate()}>
              Save Entry
            </Button>
          </div>
        </div>
      </Modal>

      <QuickAddSupplierModal
        open={supQuickOpen}
        onClose={() => setSupQuickOpen(false)}
        initialName={supInitialName}
        onCreated={(sup) => {
          setExtraSuppliers((p) => [...p, sup]);
          setSupplierId(sup.id);
        }}
      />
    </div>
  );
}
