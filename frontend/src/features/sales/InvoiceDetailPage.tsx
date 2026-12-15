import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, CheckCircle, CreditCard, Printer } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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
import type { SalesInvoice, SalesInvoiceItem } from '../../types/api';
import { formatCurrency, formatDate, formatNumber } from '../../utils/format';

interface InvoiceDetailResponse {
  invoice: SalesInvoice;
  items: SalesInvoiceItem[];
  payments: Array<{
    id: string;
    paymentNumber: string;
    paymentDate: string;
    paymentMethod: string;
    referenceNumber: string | null;
    allocatedAmount: string;
  }>;
  organization: {
    name: string;
    addressLine1: string | null;
    city: string | null;
    state: string | null;
    pinCode: string | null;
    phone: string | null;
    email: string | null;
    gstRegistered: boolean;
    gstin: string | null;
    currency: string;
  };
  invoiceSettings: {
    showBusinessGstin: boolean;
    showBusinessAddress: boolean;
    showBankDetails: boolean;
    bankDetails: string | null;
    defaultPaymentTerms: string | null;
    footerText?: string | null;
    signatureLabel?: string | null;
    showSignature?: boolean;
    printTemplate?: string;
    paperSize?: string;
    visibleFields?: Record<string, boolean>;
    signatureImageUrl?: string | null;
    stampImageUrl?: string | null;
  } | null;
}

export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [payModal, setPayModal] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'upi' | 'card' | 'bank_transfer'>('upi');
  const [payRef, setPayRef] = useState('');

  const [cancelModal, setCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const detailQ = useQuery({
    queryKey: ['invoice-detail', id],
    queryFn: () => apiClient.get<InvoiceDetailResponse>(`/sales/invoices/${id}`),
    enabled: Boolean(id),
  });

  const finalizeMutation = useMutation({
    mutationFn: () => apiClient.post(`/sales/invoices/${id}/finalize`, {}),
    onSuccess: () => {
      syncEntity(qc, 'invoices');
      showToast('success', 'Invoice finalized and stock updated');
    },
    onError: (err) => {
      showToast('error', 'Finalize failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const payMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/payments', {
        partyType: 'customer',
        salesInvoiceId: id,
        amount: Number(payAmount),
        paymentMethod: payMethod,
        referenceNumber: payRef || undefined,
        idempotencyKey: `inv-pay-${id}-${Date.now()}`,
      }),
    onSuccess: () => {
      syncEntity(qc, 'payments');
      showToast('success', 'Payment recorded');
      setPayModal(false);
    },
    onError: (err) => {
      showToast('error', 'Payment failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => apiClient.post(`/sales/invoices/${id}/cancel`, { reason: cancelReason }),
    onSuccess: () => {
      syncEntity(qc, 'invoices');
      showToast('success', 'Invoice cancelled and stock reversed');
      setCancelModal(false);
    },
    onError: (err) => {
      showToast('error', 'Cancellation failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const d = detailQ.data;
  const inv = d?.invoice;
  const org = d?.organization;
  const currency = org?.currency || 'INR';

  return (
    <div className="space-y-5">
      <div className="no-print">
        <Link to="/sales/invoices" className="inline-flex items-center gap-1 text-xs text-ink-secondary hover:text-ink mb-3">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to All Invoices
        </Link>

        <PageHeader
          title={inv ? `Invoice ${inv.invoiceNumber}` : 'Invoice Details'}
          subtitle={inv ? `${inv.customerNameSnapshot} · ${formatDate(inv.invoiceDate)}` : undefined}
          actions={
            inv && (
              <>
                <Button variant="secondary" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  Print / PDF
                </Button>
                <WhatsAppShareButton
                  documentType="INVOICE"
                  documentId={inv.id}
                  documentNumber={inv.invoiceNumber}
                  documentLabel={
                    inv.docType === 'proforma'
                      ? 'Proforma Bill'
                      : inv.docType === 'pos_bill'
                        ? 'POS Receipt'
                        : inv.docType === 'dispatch_challan'
                          ? 'Dispatch Challan'
                          : 'Invoice'
                  }
                  customerName={inv.customerNameSnapshot}
                  customerPhone={inv.customerPhoneSnapshot}
                  totalAmount={inv.grandTotal}
                  balanceDue={inv.balanceDue}
                  businessName={org?.name}
                  currency={currency}
                />
                {inv.status === 'draft' && hasPermission('sales:create') && (
                  <Button onClick={() => finalizeMutation.mutate()} isLoading={finalizeMutation.isPending}>
                    <CheckCircle className="h-4 w-4" />
                    Finalize Invoice
                  </Button>
                )}
                {(inv.status === 'finalized' || inv.status === 'partially_paid') &&
                  Number(inv.balanceDue) > 0 &&
                  hasPermission('payments:manage') && (
                    <Button
                      onClick={() => {
                        setPayAmount(inv.balanceDue);
                        setPayModal(true);
                      }}
                    >
                      <CreditCard className="h-4 w-4" />
                      Record Payment
                    </Button>
                  )}
                {inv.status !== 'draft' && inv.status !== 'cancelled' && hasPermission('sales_returns:manage') && (
                  <Link
                    to={`/sales/returns?invoiceId=${inv.id}`}
                    className="inline-flex items-center gap-1.5 h-[38px] px-4 rounded-md border border-line-strong bg-surface text-ink text-sm font-medium hover:bg-surface-subtle"
                  >
                    Sales Return
                  </Link>
                )}
                {inv.status !== 'cancelled' && hasPermission('sales:cancel') && (
                  <Button variant="danger" onClick={() => setCancelModal(true)}>
                    <Ban className="h-4 w-4" />
                    Cancel Invoice
                  </Button>
                )}
              </>
            )
          }
        />
      </div>

      {inv && org && (
        <Card
          className={`p-6 sm:p-8 print-only-container space-y-6 mx-auto ${
            d.invoiceSettings?.paperSize === 'thermal_80mm'
              ? 'max-w-[360px]'
              : d.invoiceSettings?.paperSize === 'A5'
                ? 'max-w-xl'
                : ''
          }`}
        >
          <div
            className={`flex flex-col sm:flex-row justify-between gap-4 border-b border-line pb-5 ${
              d.invoiceSettings?.printTemplate === 'modern' ? 'bg-surface-subtle -m-6 sm:-m-8 p-6 sm:p-8 mb-4 rounded-t-lg' : ''
            }`}
          >
            <div>
              <h2 className="text-lg font-bold text-ink">{org.name}</h2>
              {d.invoiceSettings?.showBusinessAddress !== false && (
                <p className="text-xs text-ink-secondary mt-1">
                  {[org.addressLine1, org.city, org.state, org.pinCode].filter(Boolean).join(', ')}
                </p>
              )}
              {org.gstRegistered && org.gstin && d.invoiceSettings?.showBusinessGstin !== false && (
                <p className="text-xs font-medium text-ink mt-0.5">GSTIN: {org.gstin}</p>
              )}
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                {inv.docType === 'pos_bill'
                  ? 'POS Receipt'
                  : inv.docType === 'proforma'
                    ? 'Proforma Bill'
                    : inv.docType === 'dispatch_challan'
                      ? 'Dispatch Challan'
                      : inv.docType === 'export_tax'
                        ? 'Export Tax Invoice'
                        : inv.docType === 'export_proforma'
                          ? 'Export Proforma'
                          : inv.docType === 'sales_adjustment'
                            ? 'Sales Adjustment'
                            : inv.gstApplicable
                              ? 'Tax Invoice'
                              : 'Sales Invoice'}
              </p>
              <p className="text-base font-bold text-ink mt-0.5">{inv.invoiceNumber}</p>
              <p className="text-xs text-ink-secondary">Date: {formatDate(inv.invoiceDate)}</p>
              {inv.dueDate && <p className="text-xs text-ink-secondary">Due: {formatDate(inv.dueDate)}</p>}
              <div className="mt-1.5">
                <StatusBadge status={inv.status} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <p className="font-semibold uppercase text-ink-secondary mb-1">Bill To</p>
              <p className="text-sm font-semibold text-ink">{inv.customerNameSnapshot}</p>
              {inv.customerPhoneSnapshot && <p className="text-ink-secondary">Phone: {inv.customerPhoneSnapshot}</p>}
              {inv.billingAddressSnapshot && <p className="text-ink-secondary">{inv.billingAddressSnapshot}</p>}
              {inv.customerGstinSnapshot && <p className="font-medium text-ink mt-0.5">GSTIN: {inv.customerGstinSnapshot}</p>}
            </div>
            <div className="sm:text-right">
              <p className="font-semibold uppercase text-ink-secondary mb-1">Supply Details</p>
              <p className="text-ink">Place of Supply: {inv.placeOfSupply || org.state || '-'}</p>
              <p className="text-ink-secondary">
                Tax Type: {inv.gstApplicable ? (inv.isInterState ? 'IGST' : 'CGST + SGST') : 'Non-GST'}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto border border-line rounded">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-surface-bg border-b border-line text-xs font-semibold text-ink-secondary">
                  <th className="p-2.5">#</th>
                  <th className="p-2.5">Item</th>
                  <th className="p-2.5 text-right">Qty</th>
                  <th className="p-2.5 text-right">Rate</th>
                  <th className="p-2.5 text-right">Disc</th>
                  <th className="p-2.5 text-right">Taxable</th>
                  {inv.gstApplicable && <th className="p-2.5 text-right">Tax</th>}
                  <th className="p-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {d.items.map((item, idx) => (
                  <tr key={item.id}>
                    <td className="p-2.5 text-ink-secondary">{idx + 1}</td>
                    <td className="p-2.5">
                      <p className="font-medium text-ink">{item.productNameSnapshot}</p>
                      <p className="text-xs text-ink-secondary">{item.skuSnapshot}</p>
                    </td>
                    <td className="p-2.5 text-right">
                      {formatNumber(item.quantity)} {item.unitNameSnapshot}
                    </td>
                    <td className="p-2.5 text-right">{formatCurrency(item.unitPrice, currency)}</td>
                    <td className="p-2.5 text-right">{formatCurrency(item.discountAmount, currency)}</td>
                    <td className="p-2.5 text-right">{formatCurrency(item.taxableAmount, currency)}</td>
                    {inv.gstApplicable && (
                      <td className="p-2.5 text-right">
                        {formatCurrency(item.taxAmount, currency)} ({formatNumber(item.taxRate)}%)
                      </td>
                    )}
                    <td className="p-2.5 text-right font-medium">{formatCurrency(item.lineTotal, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row justify-between gap-6">
            <div className="text-xs text-ink-secondary space-y-2 max-w-md">
              {inv.notes && (
                <div>
                  <p className="font-semibold text-ink">Notes</p>
                  <p>{inv.notes}</p>
                </div>
              )}
              {inv.cancellationReason && (
                <div className="p-2.5 rounded bg-status-errorBg border border-status-errorBorder text-status-errorText">
                  <p className="font-semibold">Cancellation Reason</p>
                  <p>{inv.cancellationReason}</p>
                </div>
              )}
              {d.invoiceSettings?.showBankDetails && d.invoiceSettings.bankDetails && (
                <div>
                  <p className="font-semibold text-ink">Bank Details</p>
                  <p className="whitespace-pre-line">{d.invoiceSettings.bankDetails}</p>
                </div>
              )}
            </div>

            <div className="w-full max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-secondary">Subtotal</span>
                <span>{formatCurrency(inv.subtotal, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-secondary">Discount</span>
                <span>-{formatCurrency(inv.discountAmount, currency)}</span>
              </div>
              {inv.gstApplicable && (
                inv.isInterState ? (
                  <div className="flex justify-between">
                    <span className="text-ink-secondary">IGST</span>
                    <span>{formatCurrency(inv.igstAmount, currency)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span className="text-ink-secondary">CGST</span>
                      <span>{formatCurrency(inv.cgstAmount, currency)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-secondary">SGST</span>
                      <span>{formatCurrency(inv.sgstAmount, currency)}</span>
                    </div>
                  </>
                )
              )}
              {Number((inv as unknown as { shippingCharges?: string }).shippingCharges || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-ink-secondary">Shipping Charges</span>
                  <span>{formatCurrency((inv as unknown as { shippingCharges: string }).shippingCharges, currency)}</span>
                </div>
              )}
              {Number((inv as unknown as { packagingCharges?: string }).packagingCharges || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-ink-secondary">Packaging Charges</span>
                  <span>{formatCurrency((inv as unknown as { packagingCharges: string }).packagingCharges, currency)}</span>
                </div>
              )}
              {Number((inv as unknown as { additionalCharges?: string }).additionalCharges || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-ink-secondary">Additional Charges</span>
                  <span>{formatCurrency((inv as unknown as { additionalCharges: string }).additionalCharges, currency)}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-bold border-t border-line pt-2">
                <span>Grand Total</span>
                <span>{formatCurrency(inv.grandTotal, currency)}</span>
              </div>
              <div className="flex justify-between text-status-successText">
                <span>Amount Paid</span>
                <span>{formatCurrency(inv.paidAmount, currency)}</span>
              </div>
              <div className="flex justify-between font-semibold text-status-warningText">
                <span>Balance Due</span>
                <span>{formatCurrency(inv.balanceDue, currency)}</span>
              </div>
            </div>
          </div>

          <div className="border-t border-line pt-4 flex flex-col sm:flex-row justify-between items-end gap-4 text-xs text-ink-secondary">
            <div className="max-w-lg">
              {(inv as unknown as { termsAndConditions?: string }).termsAndConditions && (
                <p className="mb-1">
                  <strong className="text-ink">Terms: </strong>
                  {(inv as unknown as { termsAndConditions: string }).termsAndConditions}
                </p>
              )}
              {d.invoiceSettings?.footerText && <p>{d.invoiceSettings.footerText}</p>}
            </div>
            {d.invoiceSettings?.showSignature !== false && (
              <div className="text-right pt-2 w-52 shrink-0 flex flex-col items-end gap-1">
                {d.invoiceSettings?.signatureImageUrl && (
                  <img
                    src={d.invoiceSettings.signatureImageUrl}
                    alt="Authorized Signature"
                    className="h-14 object-contain"
                  />
                )}
                {d.invoiceSettings?.stampImageUrl && (
                  <img
                    src={d.invoiceSettings.stampImageUrl}
                    alt="Business Stamp"
                    className="h-12 object-contain"
                  />
                )}
                <p className="font-medium text-ink pt-1.5 border-t border-line w-full">
                  {d.invoiceSettings?.signatureLabel || 'Authorized Signatory'}
                </p>
              </div>
            )}
          </div>

          {d.payments.length > 0 && (
            <div className="border-t border-line pt-4">
              <p className="text-xs font-semibold uppercase text-ink-secondary mb-2">
                Recorded Payments
              </p>
              <div className="divide-y divide-line text-xs">
                {d.payments.map((p) => (
                  <div key={p.id} className="py-1.5 flex justify-between">
                    <span>
                      {p.paymentNumber} · {formatDate(p.paymentDate)} ·{' '}
                      <span className="uppercase">{p.paymentMethod}</span>
                      {p.referenceNumber ? ` (${p.referenceNumber})` : ''}
                    </span>
                    <span className="font-medium">{formatCurrency(p.allocatedAmount, currency)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      <Modal open={payModal} onClose={() => setPayModal(false)} title="Record Customer Payment">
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
            label="Payment Method"
            value={payMethod}
            onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
          >
            <option value="upi">UPI</option>
            <option value="cash">Cash</option>
            <option value="card">Card</option>
            <option value="bank_transfer">Bank Transfer</option>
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
              Record Payment
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={cancelModal} onClose={() => setCancelModal(false)} title="Cancel Invoice">
        <div className="space-y-4">
          <p className="text-xs text-ink-secondary">
            Finalized invoices are never deleted. Cancelling creates an audit record and reverses dispatched stock.
          </p>
          <Input
            label="Cancellation Reason"
            required
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Order returned / billing error"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCancelModal(false)}>
              Keep Invoice
            </Button>
            <Button
              variant="danger"
              disabled={cancelReason.trim().length < 2}
              onClick={() => cancelMutation.mutate()}
              isLoading={cancelMutation.isPending}
            >
              Confirm Cancellation
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
