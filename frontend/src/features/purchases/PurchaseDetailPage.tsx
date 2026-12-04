import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle, CreditCard } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatusBadge } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Purchase } from '../../types/api';
import { formatCurrency, formatDate, formatNumber } from '../../utils/format';

interface PurchaseItemRow {
  id: string;
  productNameSnapshot: string;
  skuSnapshot: string;
  unitNameSnapshot: string;
  quantity: string;
  unitCost: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
}

export function PurchaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const currency = activeOrg?.currency || 'INR';

  const [payModal, setPayModal] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'upi' | 'card' | 'bank_transfer'>('bank_transfer');
  const [payRef, setPayRef] = useState('');

  const detailQ = useQuery({
    queryKey: ['purchase-detail', id],
    queryFn: () =>
      apiClient.get<{ purchase: Purchase; items: PurchaseItemRow[] }>(`/purchases/${id}`),
    enabled: Boolean(id),
  });

  const receiveMutation = useMutation({
    mutationFn: () => apiClient.post(`/purchases/${id}/receive`, {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchase-detail', id] });
      showToast('success', 'Goods received', 'Inventory balances updated');
    },
    onError: (err) => {
      showToast('error', 'Receive failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const payMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/payments', {
        partyType: 'supplier',
        purchaseId: id,
        amount: Number(payAmount),
        paymentMethod: payMethod,
        referenceNumber: payRef || undefined,
        idempotencyKey: `pur-pay-${id}-${Date.now()}`,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchase-detail', id] });
      showToast('success', 'Payment recorded');
      setPayModal(false);
    },
    onError: (err) => {
      showToast('error', 'Payment failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const pur = detailQ.data?.purchase;
  const items = detailQ.data?.items ?? [];

  return (
    <div className="space-y-5">
      <Link to="/purchases" className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Purchases
      </Link>

      <PageHeader
        title={pur?.purchaseNumber || 'Purchase Details'}
        subtitle={pur ? `${pur.supplierNameSnapshot} · ${formatDate(pur.purchaseDate)}` : undefined}
        actions={
          pur && (
            <>
              {pur.status === 'draft' && (
                <Button onClick={() => receiveMutation.mutate()} isLoading={receiveMutation.isPending}>
                  <CheckCircle className="h-4 w-4" />
                  Receive Goods
                </Button>
              )}
              {(pur.status === 'received' || pur.status === 'partially_paid') &&
                Number(pur.balanceDue) > 0 && (
                  <Button
                    onClick={() => {
                      setPayAmount(pur.balanceDue);
                      setPayModal(true);
                    }}
                  >
                    <CreditCard className="h-4 w-4" />
                    Record Payment
                  </Button>
                )}
            </>
          )
        }
      />

      {pur && (
        <Card className="p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
            <div>
              <p className="text-xs text-ink-secondary">Supplier</p>
              <p className="text-sm font-semibold text-ink">{pur.supplierNameSnapshot}</p>
              {pur.supplierInvoiceNumber && (
                <p className="text-xs text-ink-secondary">Bill #: {pur.supplierInvoiceNumber}</p>
              )}
            </div>
            <StatusBadge status={pur.status} />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-bg border-b border-line text-xs font-semibold text-ink-secondary">
                  <th className="p-2.5">Product</th>
                  <th className="p-2.5 text-right">Qty</th>
                  <th className="p-2.5 text-right">Unit Cost</th>
                  <th className="p-2.5 text-right">Tax</th>
                  <th className="p-2.5 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-sm">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="p-2.5">
                      <p className="font-medium">{item.productNameSnapshot}</p>
                      <p className="text-xs text-ink-secondary">{item.skuSnapshot}</p>
                    </td>
                    <td className="p-2.5 text-right">
                      {formatNumber(item.quantity)} {item.unitNameSnapshot}
                    </td>
                    <td className="p-2.5 text-right">{formatCurrency(item.unitCost, currency)}</td>
                    <td className="p-2.5 text-right">{formatCurrency(item.taxAmount, currency)}</td>
                    <td className="p-2.5 text-right font-medium">
                      {formatCurrency(item.lineTotal, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <div className="w-full max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-secondary">Subtotal</span>
                <span>{formatCurrency(pur.subtotal, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-secondary">Discount</span>
                <span>-{formatCurrency(pur.discountAmount, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-secondary">Tax</span>
                <span>{formatCurrency(pur.taxAmount, currency)}</span>
              </div>
              <div className="flex justify-between font-semibold border-t border-line pt-1.5">
                <span>Grand Total</span>
                <span>{formatCurrency(pur.grandTotal, currency)}</span>
              </div>
              <div className="flex justify-between text-status-successText">
                <span>Paid</span>
                <span>{formatCurrency(pur.paidAmount, currency)}</span>
              </div>
              <div className="flex justify-between font-semibold text-status-warningText">
                <span>Balance Due</span>
                <span>{formatCurrency(pur.balanceDue, currency)}</span>
              </div>
            </div>
          </div>
        </Card>
      )}

      <Modal open={payModal} onClose={() => setPayModal(false)} title="Record Supplier Payment">
        <div className="space-y-4">
          <Input
            label="Amount"
            type="number"
            step="0.01"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
            required
          />
          <Select
            label="Method"
            value={payMethod}
            onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
          >
            <option value="bank_transfer">Bank Transfer</option>
            <option value="upi">UPI</option>
            <option value="cash">Cash</option>
            <option value="card">Card</option>
          </Select>
          <Input
            label="Reference #"
            value={payRef}
            onChange={(e) => setPayRef(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPayModal(false)}>
              Cancel
            </Button>
            <Button onClick={() => payMutation.mutate()} isLoading={payMutation.isPending}>
              Save Payment
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
