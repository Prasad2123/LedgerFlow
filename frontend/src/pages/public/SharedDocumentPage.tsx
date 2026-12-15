import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Printer } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Card';
import { LedgerFlowLogo } from '../../components/ui/Logo';
import { apiClient, ApiClientError } from '../../services/apiClient';
import { formatCurrency, formatDate, formatNumber } from '../../utils/format';
import { usePageSeo } from '../../utils/seo';

interface SharedDocumentPayload {
  documentType: string;
  documentLabel: string;
  documentNumber: string;
  documentDate: string;
  dueDate: string | null;
  status: string;
  currencyCode: string;
  gstApplicable: boolean;
  isInterState: boolean;
  taxInclusive: boolean;
  business: {
    name: string;
    gstRegistered: boolean;
    gstin: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    bankDetails: string | null;
    termsAndConditions: string | null;
    footerText: string | null;
  };
  customer: {
    name: string;
    phone: string | null;
    gstin: string | null;
    address: string | null;
    placeOfSupply: string | null;
  };
  items: Array<{
    name: string;
    sku: string;
    hsnSac: string | null;
    unit: string;
    quantity: string;
    unitPrice: string;
    discountAmount: string;
    taxRate: string;
    taxAmount: string;
    lineTotal: string;
  }>;
  summary: {
    subtotal: string;
    discountAmount: string;
    taxableAmount: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    taxAmount: string;
    shippingCharges: string;
    packagingCharges: string;
    additionalCharges: string;
    grandTotal: string;
    paidAmount: string;
    balanceDue: string;
    paymentMethod: string | null;
    referenceNumber: string | null;
    notes: string | null;
  };
  expiresAt: string;
}

export function SharedDocumentPage() {
  const { token } = useParams<{ token: string }>();

  usePageSeo({
    title: 'Shared Document | LedgerFlow',
    noindex: true,
  });

  const docQ = useQuery({
    queryKey: ['public-shared-doc', token],
    queryFn: () => apiClient.get<SharedDocumentPayload>(`/public/share/${token}`),
    enabled: Boolean(token),
    retry: false,
  });

  if (docQ.isLoading) {
    return (
      <div className="min-h-screen bg-surface-bg py-12 px-4">
        <div className="max-w-4xl mx-auto bg-surface border border-line rounded-md p-8 space-y-4">
          <div className="h-6 w-48 bg-surface-subtle border border-line rounded" />
          <div className="h-64 bg-surface-subtle border border-line rounded" />
        </div>
      </div>
    );
  }

  if (docQ.isError || !docQ.data) {
    const apiErr = docQ.error instanceof ApiClientError ? docQ.error : null;
    const isExpired = apiErr?.status === 410 || apiErr?.code === 'SHARE_LINK_EXPIRED';

    return (
      <div className="min-h-screen bg-surface-bg flex items-center justify-center px-4 py-12">
        <div className="max-w-md w-full bg-surface border border-line rounded-md p-7 space-y-4 text-center">
          <div className="inline-flex items-center justify-center w-10 h-10 border border-status-errorBorder bg-status-errorBg text-status-errorText mx-auto">
            <AlertCircle className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <h1 className="text-xl font-semibold text-ink">
            {isExpired ? 'Share Link Expired' : 'Document Link Unavailable'}
          </h1>
          <p className="text-sm text-ink-secondary leading-relaxed">
            {isExpired
              ? 'This shared document link has expired after its 30-day access window. Request a fresh link from the business.'
              : apiErr?.message || 'This shared document link is invalid or no longer available.'}
          </p>
          <div className="pt-2">
            <Link
              to="/"
              className="inline-flex items-center justify-center px-4 py-2 rounded-md border border-line-strong bg-surface text-xs font-medium text-ink hover:bg-surface-subtle"
            >
              Visit LedgerFlow
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const d = docQ.data;
  const currency = d.currencyCode || 'INR';
  const isPaymentReceipt = d.documentType === 'PAYMENT_RECEIPT';

  return (
    <div className="min-h-screen bg-surface-bg py-6 sm:py-10 px-4">
      <div className="max-w-4xl mx-auto space-y-4">
        {/* Top Action Bar (hidden when printing) */}
        <div className="no-print bg-surface border border-line rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <LedgerFlowLogo size="sm" showText />
            <span className="text-xs font-mono text-ink-muted hidden sm:inline">
              | Verified Customer Copy
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-ink-secondary hidden sm:inline">
              Valid until {formatDate(d.expiresAt)}
            </span>
            <Button type="button" onClick={() => window.print()}>
              <Printer className="h-4 w-4" strokeWidth={1.75} />
              Download PDF / Print
            </Button>
          </div>
        </div>

        {/* Printable Document Sheet */}
        <div className="bg-surface border border-line-strong rounded-md p-6 sm:p-9 print-only-container space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row justify-between gap-4 border-b border-line pb-5">
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-ink">{d.business.name}</h1>
              {d.business.address && (
                <p className="text-xs text-ink-secondary max-w-md">{d.business.address}</p>
              )}
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-ink-secondary">
                {d.business.phone && <span>Phone: {d.business.phone}</span>}
                {d.business.email && <span>Email: {d.business.email}</span>}
              </div>
              {d.business.gstin && (
                <p className="text-xs font-medium text-ink pt-0.5">GSTIN: {d.business.gstin}</p>
              )}
            </div>

            <div className="sm:text-right space-y-1">
              <p className="text-xs font-mono uppercase tracking-[0.12em] text-brand font-semibold">
                {d.documentLabel}
              </p>
              <p className="text-lg font-bold text-ink">{d.documentNumber}</p>
              <p className="text-xs text-ink-secondary">Date: {formatDate(d.documentDate)}</p>
              {d.dueDate && (
                <p className="text-xs text-ink-secondary">
                  {d.documentType === 'QUOTATION' ? 'Valid Until' : 'Due Date'}:{' '}
                  {formatDate(d.dueDate)}
                </p>
              )}
              <div className="pt-1">
                <StatusBadge status={d.status} />
              </div>
            </div>
          </div>

          {/* Party & Reference Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs border border-line bg-surface-bg p-4 rounded-md">
            <div className="space-y-0.5">
              <p className="text-[11px] font-mono uppercase tracking-wider text-ink-secondary mb-1">
                {isPaymentReceipt ? 'Received From' : 'Bill To'}
              </p>
              <p className="text-sm font-semibold text-ink">{d.customer.name}</p>
              {d.customer.phone && <p className="text-ink-secondary">Phone: {d.customer.phone}</p>}
              {d.customer.address && <p className="text-ink-secondary">{d.customer.address}</p>}
              {d.customer.gstin && (
                <p className="font-medium text-ink pt-0.5">GSTIN: {d.customer.gstin}</p>
              )}
            </div>

            <div className="sm:text-right space-y-0.5">
              <p className="text-[11px] font-mono uppercase tracking-wider text-ink-secondary mb-1">
                Document Details
              </p>
              {d.customer.placeOfSupply && (
                <p className="text-ink">Place of Supply: {d.customer.placeOfSupply}</p>
              )}
              {d.summary.paymentMethod && (
                <p className="text-ink uppercase">
                  Payment Mode: {d.summary.paymentMethod.replace('_', ' ')}
                </p>
              )}
              {d.summary.referenceNumber && (
                <p className="text-ink-secondary">Ref: {d.summary.referenceNumber}</p>
              )}
              {!isPaymentReceipt && (
                <p className="text-ink-secondary">
                  Tax Mode: {d.gstApplicable ? (d.isInterState ? 'IGST' : 'CGST + SGST') : 'Non-GST'}
                </p>
              )}
            </div>
          </div>

          {/* Line Items / Allocated Invoices */}
          {d.items.length > 0 && (
            <div className="overflow-x-auto border border-line rounded-md">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-surface-bg border-b border-line text-xs font-semibold text-ink-secondary">
                    <th className="p-2.5">#</th>
                    <th className="p-2.5">{isPaymentReceipt ? 'Allocation' : 'Item'}</th>
                    {!isPaymentReceipt && <th className="p-2.5 text-right">Qty</th>}
                    {!isPaymentReceipt && <th className="p-2.5 text-right">Rate</th>}
                    {!isPaymentReceipt && d.gstApplicable && (
                      <th className="p-2.5 text-right">Tax</th>
                    )}
                    <th className="p-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.items.map((item, idx) => (
                    <tr key={`${item.sku}-${idx}`}>
                      <td className="p-2.5 text-ink-secondary">{idx + 1}</td>
                      <td className="p-2.5">
                        <p className="font-medium text-ink">{item.name}</p>
                        <p className="text-xs text-ink-muted font-mono">
                          {item.sku}
                          {item.hsnSac ? ` | HSN: ${item.hsnSac}` : ''}
                        </p>
                      </td>
                      {!isPaymentReceipt && (
                        <td className="p-2.5 text-right whitespace-nowrap">
                          {formatNumber(item.quantity)} {item.unit}
                        </td>
                      )}
                      {!isPaymentReceipt && (
                        <td className="p-2.5 text-right whitespace-nowrap">
                          {formatCurrency(item.unitPrice, currency)}
                        </td>
                      )}
                      {!isPaymentReceipt && d.gstApplicable && (
                        <td className="p-2.5 text-right whitespace-nowrap">
                          {formatCurrency(item.taxAmount, currency)} ({formatNumber(item.taxRate)}%)
                        </td>
                      )}
                      <td className="p-2.5 text-right font-medium whitespace-nowrap">
                        {formatCurrency(item.lineTotal, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Notes, Terms & Financial Totals */}
          <div className="flex flex-col sm:flex-row justify-between gap-6 pt-2">
            <div className="text-xs text-ink-secondary space-y-2.5 max-w-md">
              {d.summary.notes && (
                <div>
                  <p className="font-semibold text-ink">Notes</p>
                  <p>{d.summary.notes}</p>
                </div>
              )}
              {d.business.bankDetails && (
                <div>
                  <p className="font-semibold text-ink">Bank Details</p>
                  <p className="whitespace-pre-line">{d.business.bankDetails}</p>
                </div>
              )}
              {d.business.termsAndConditions && (
                <div>
                  <p className="font-semibold text-ink">Terms &amp; Conditions</p>
                  <p className="whitespace-pre-line">{d.business.termsAndConditions}</p>
                </div>
              )}
            </div>

            <div className="w-full sm:max-w-xs space-y-1.5 text-sm">
              {!isPaymentReceipt && (
                <>
                  <div className="flex justify-between">
                    <span className="text-ink-secondary">Subtotal</span>
                    <span>{formatCurrency(d.summary.subtotal, currency)}</span>
                  </div>
                  {Number(d.summary.discountAmount) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-ink-secondary">Discount</span>
                      <span>-{formatCurrency(d.summary.discountAmount, currency)}</span>
                    </div>
                  )}
                  {Number(d.summary.cgstAmount) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-ink-secondary">CGST</span>
                      <span>{formatCurrency(d.summary.cgstAmount, currency)}</span>
                    </div>
                  )}
                  {Number(d.summary.sgstAmount) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-ink-secondary">SGST</span>
                      <span>{formatCurrency(d.summary.sgstAmount, currency)}</span>
                    </div>
                  )}
                  {Number(d.summary.igstAmount) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-ink-secondary">IGST</span>
                      <span>{formatCurrency(d.summary.igstAmount, currency)}</span>
                    </div>
                  )}
                  {Number(d.summary.taxAmount) > 0 &&
                    Number(d.summary.cgstAmount) === 0 &&
                    Number(d.summary.sgstAmount) === 0 &&
                    Number(d.summary.igstAmount) === 0 && (
                      <div className="flex justify-between">
                        <span className="text-ink-secondary">Tax</span>
                        <span>{formatCurrency(d.summary.taxAmount, currency)}</span>
                      </div>
                    )}
                </>
              )}
              <div className="flex justify-between font-bold text-base text-ink border-t border-line pt-2">
                <span>{isPaymentReceipt ? 'Amount Paid' : 'Grand Total'}</span>
                <span>{formatCurrency(d.summary.grandTotal, currency)}</span>
              </div>
              {!isPaymentReceipt && Number(d.summary.paidAmount) > 0 && (
                <div className="flex justify-between text-xs text-ink-secondary">
                  <span>Paid Amount</span>
                  <span>{formatCurrency(d.summary.paidAmount, currency)}</span>
                </div>
              )}
              {!isPaymentReceipt && Number(d.summary.balanceDue) > 0 && (
                <div className="flex justify-between text-sm font-semibold text-status-warningText">
                  <span>Balance Due</span>
                  <span>{formatCurrency(d.summary.balanceDue, currency)}</span>
                </div>
              )}
            </div>
          </div>

          {d.business.footerText && (
            <div className="pt-4 border-t border-line text-center text-xs text-ink-secondary">
              {d.business.footerText}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
