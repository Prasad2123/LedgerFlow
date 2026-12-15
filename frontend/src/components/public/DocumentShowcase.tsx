import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Receipt,
  RotateCcw,
  ShoppingBag,
} from 'lucide-react';
import { useState, type ElementType } from 'react';
import { Link } from 'react-router-dom';
import { LedgerFlowLogo } from '../ui/Logo';

interface DocumentSpec {
  id: string;
  label: string;
  category: string;
  icon: ElementType;
  title: string;
  description: string;
  benefits: string[];
  docBadge: string;
  docNumber: string;
  docDate: string;
  partyLabel: string;
  partyName: string;
  partyMeta: string;
  placeOfSupply: string;
  columns: [string, string, string, string];
  rows: Array<[string, string, string, string]>;
  summaryRows: Array<{ label: string; value: string; bold?: boolean }>;
  footerNote: string;
}

const DOCUMENTS: DocumentSpec[] = [
  {
    id: 'gst-invoice',
    label: 'GST Invoice',
    category: 'Sales & Billing',
    icon: FileText,
    title: 'GST Tax Invoice',
    description:
      'Create finalized GST invoices with HSN/SAC codes, CGST/SGST or IGST tax splits, automatic stock deduction, and Print / PDF support.',
    benefits: [
      'Automatic intra-state CGST + SGST or inter-state IGST calculation',
      'HSN/SAC codes and tax-inclusive or tax-exclusive pricing modes',
      'Live stock deduction across warehouses upon finalization',
      'Customer balance tracking, payment allocations, and Print / PDF export',
    ],
    docBadge: 'TAX INVOICE (FINALIZED)',
    docNumber: 'INV-2026-0142',
    docDate: '04 Dec 2026',
    partyLabel: 'Billed To',
    partyName: 'Apex Enterprises (Sample)',
    partyMeta: 'GSTIN: 29ABCDE1234F1Z5 · Bengaluru',
    placeOfSupply: '29 - Karnataka',
    columns: ['Item / HSN', 'Qty', 'Rate & Tax', 'Total'],
    rows: [
      ['Wireless Mouse (8471)', '10 PCS', '₹750 · 18%', '₹8,850.00'],
      ['USB-C Hub (8473)', '4 PCS', '₹1,450 · 18%', '₹6,844.00'],
    ],
    summaryRows: [
      { label: 'Taxable Subtotal', value: '₹13,300.00' },
      { label: 'CGST (9%) + SGST (9%)', value: '₹2,394.00' },
      { label: 'Grand Total', value: '₹15,694.00', bold: true },
    ],
    footerNote: 'Stock synced from Main Warehouse · Print / PDF ready',
  },
  {
    id: 'non-gst-invoice',
    label: 'Non-GST Invoice',
    category: 'Sales & Billing',
    icon: Receipt,
    title: 'Non-GST Retail Invoice',
    description:
      'Issue clean bills of supply for non-GST registered businesses or tax-exempt items while maintaining full inventory and payment tracking.',
    benefits: [
      'Configurable GST toggle at organization and product levels',
      'Fast walk-in customer or registered customer billing',
      'Automatic inventory deduction on invoice finalization',
      'Supports partial payments and overdue balance reminders',
    ],
    docBadge: 'BILL OF SUPPLY',
    docNumber: 'INV-2026-0143',
    docDate: '04 Dec 2026',
    partyLabel: 'Customer',
    partyName: 'Walk-in Counter (Sample)',
    partyMeta: 'Retail Counter Sale · Tax Exempt',
    placeOfSupply: 'Store Branch',
    columns: ['Item / SKU', 'Qty', 'Rate', 'Amount'],
    rows: [
      ['HDMI Cable 2m (SKU-005)', '3 PCS', '₹299.00', '₹897.00'],
      ['AA Battery Pack (SKU-019)', '2 PKT', '₹180.00', '₹360.00'],
    ],
    summaryRows: [
      { label: 'Subtotal', value: '₹1,257.00' },
      { label: 'Tax', value: '₹0.00 (Exempt)' },
      { label: 'Grand Total', value: '₹1,257.00', bold: true },
    ],
    footerNote: 'Immediate settlement supported via Cash, UPI, or Card',
  },
  {
    id: 'quotation',
    label: 'Quotation',
    category: 'Pre-Sales',
    icon: FileSpreadsheet,
    title: 'Sales Quotation',
    description:
      'Prepare itemized customer estimates with validity dates and convert approved quotes directly into a Sales Order or Invoice.',
    benefits: [
      'Clear validity date and custom notes/terms per quote',
      'One-click duplicate for repeat customer enquiries',
      'Direct conversion into Sales Order or Finalized Invoice',
      'Zero accidental stock deduction until sale confirmation',
    ],
    docBadge: 'QUOTATION (SENT)',
    docNumber: 'QTN-2026-0029',
    docDate: '04 Dec 2026',
    partyLabel: 'Prepared For',
    partyName: 'Bright Office Solutions (Sample)',
    partyMeta: 'Valid Until: 19 Dec 2026',
    placeOfSupply: '27 - Maharashtra (IGST)',
    columns: ['Item Description', 'Qty', 'Unit Price', 'Est. Total'],
    rows: [
      ['Workstation Monitor 24"', '5 PCS', '₹11,800 · 18%', '₹69,620.00'],
      ['Mechanical Keyboard', '5 PCS', '₹2,100 · 18%', '₹12,390.00'],
    ],
    summaryRows: [
      { label: 'Taxable Amount', value: '₹69,500.00' },
      { label: 'IGST (18%)', value: '₹12,510.00' },
      { label: 'Quoted Total', value: '₹82,010.00', bold: true },
    ],
    footerNote: 'Ready to convert to Sales Order or Invoice in 1 click',
  },
  {
    id: 'sales-order',
    label: 'Sales Order',
    category: 'Sales Fulfillment',
    icon: ClipboardList,
    title: 'Sales Order',
    description:
      'Confirm customer commitments and fulfill quantities incrementally into one or multiple invoices without losing order balance.',
    benefits: [
      'Partial or full conversion from Sales Order to Invoices',
      'Tracks fulfilled vs remaining ordered quantities per line',
      'Warehouse selection linked directly to customer shipment',
      'Maintains complete reference trail from Quote to Payment',
    ],
    docBadge: 'SALES ORDER (CONFIRMED)',
    docNumber: 'SO-2026-0018',
    docDate: '04 Dec 2026',
    partyLabel: 'Order From',
    partyName: 'Metro Retail Co. (Sample)',
    partyMeta: 'Warehouse: Main Warehouse',
    placeOfSupply: 'Fulfilled: 60%',
    columns: ['Item', 'Ordered', 'Invoiced', 'Line Total'],
    rows: [
      ['Gigabit Wi-Fi Router', '10 PCS', '6 PCS', '₹25,370.00'],
      ['USB Flash Drive 64GB', '20 PCS', '20 PCS', '₹11,776.40'],
    ],
    summaryRows: [
      { label: 'Order Subtotal', value: '₹31,480.00' },
      { label: 'Tax (GST 18%)', value: '₹5,666.40' },
      { label: 'Order Value', value: '₹37,146.40', bold: true },
    ],
    footerNote: '4 Router units open for next invoice batch',
  },
  {
    id: 'purchase-order',
    label: 'Purchase Order',
    category: 'Procurement',
    icon: ShoppingBag,
    title: 'Purchase Order',
    description:
      'Issue structured supplier orders specifying destination warehouse, expected delivery dates, negotiated costs, and optional approval gating.',
    benefits: [
      'Links supplier details directly to destination warehouse',
      'Tracks draft, approved, partially received, and completed states',
      'Feeds quantities directly into Goods Receipts (GRNs)',
      'Approval workflow support when configured by owner',
    ],
    docBadge: 'PURCHASE ORDER (ISSUED)',
    docNumber: 'PO-2026-0041',
    docDate: '04 Dec 2026',
    partyLabel: 'Supplier',
    partyName: 'TechSource Distributors (Sample)',
    partyMeta: 'Destination: Main Warehouse · Net 30',
    placeOfSupply: 'Expected: 08 Dec 2026',
    columns: ['Item', 'Ordered', 'Unit Cost', 'Line Total'],
    rows: [
      ['Laser Printer', '6 PCS', '₹9,200.00', '₹65,136.00'],
      ['Business Laptop 15"', '4 PCS', '₹38,000.00', '₹1,79,360.00'],
    ],
    summaryRows: [
      { label: 'Order Net Value', value: '₹2,07,200.00' },
      { label: 'Input Tax (18%)', value: '₹37,296.00' },
      { label: 'PO Total', value: '₹2,44,496.00', bold: true },
    ],
    footerNote: 'Receive against this PO via Goods Receipt Note (GRN)',
  },
  {
    id: 'goods-receipt',
    label: 'Goods Receipt (GRN)',
    category: 'Warehouse Intake',
    icon: ClipboardCheck,
    title: 'Goods Receipt Note (GRN)',
    description:
      'Verify physical incoming stock before billing: record good vs damaged quantities, batch numbers, and expiry dates with automatic bill generation.',
    benefits: [
      'Separates good stock from damaged items automatically',
      'Assigns batch numbers and expiry dates during warehouse intake',
      'Recalculates weighted moving average cost on good stock',
      'Optional one-step Purchase Bill creation from verified receipt',
    ],
    docBadge: 'GRN VERIFIED',
    docNumber: 'GRN-2026-0019',
    docDate: '04 Dec 2026',
    partyLabel: 'Received From',
    partyName: 'TechSource Distributors (Sample)',
    partyMeta: 'Ref PO: PO-2026-0041 · Main Warehouse',
    placeOfSupply: 'Batch: B-2026-12',
    columns: ['Product', 'Good Qty', 'Damaged', 'Valuation Cost'],
    rows: [
      ['Laser Printer', '5 PCS', '1 PCS (Excl.)', '₹9,200.00 / pc'],
      ['Business Laptop 15"', '4 PCS', '0 PCS', '₹38,000.00 / pc'],
    ],
    summaryRows: [
      { label: 'Units Added to Stock', value: '9 PCS' },
      { label: 'Damaged Excluded', value: '1 PCS' },
      { label: 'Linked Supplier Bill', value: 'Generated Automatically', bold: true },
    ],
    footerNote: 'Only verified good stock enters sellable warehouse balance',
  },
  {
    id: 'purchase-entry',
    label: 'Purchase Entry',
    category: 'Procurement',
    icon: FileCheck2,
    title: 'Purchase Bill Entry',
    description:
      'Record supplier invoices in draft or received state, adding stock to warehouses while tracking vendor payables and input tax.',
    benefits: [
      'Draft verification or immediate stock receipt into warehouse',
      'Captures supplier bill reference, shipping charges, and discounts',
      'Updates weighted average product cost and supplier ledger',
      'Supports batch/expiry entry directly on purchase lines',
    ],
    docBadge: 'PURCHASE BILL (RECEIVED)',
    docNumber: 'PUR-2026-0035',
    docDate: '04 Dec 2026',
    partyLabel: 'Supplier Bill',
    partyName: 'Prime Hardware Wholesale (Sample)',
    partyMeta: 'Vendor Inv #PHW-204 · Terms: Net 15',
    placeOfSupply: 'Main Warehouse',
    columns: ['Product', 'Qty', 'Unit Cost', 'Bill Amount'],
    rows: [
      ['Wired Keyboard', '20 PCS', '₹680 · 18%', '₹16,048.00'],
      ['HDMI Cable 2m', '30 PCS', '₹140 · 18%', '₹4,956.00'],
    ],
    summaryRows: [
      { label: 'Taxable Value', value: '₹17,800.00' },
      { label: 'GST Input Tax', value: '₹3,204.00' },
      { label: 'Payable Total', value: '₹21,004.00', bold: true },
    ],
    footerNote: 'Vendor balance updated in Supplier Ageing & Ledger',
  },
  {
    id: 'payment-receipt',
    label: 'Payment Receipt',
    category: 'Finance & Settlement',
    icon: CreditCard,
    title: 'Payment Receipt & Payout',
    description:
      'Record incoming customer receipts and outgoing supplier payments with invoice allocations and duplicate-submission idempotency protection.',
    benefits: [
      'Supports Cash, UPI, Bank Transfer, Card, and Cheque references',
      'Allocates partial or full amounts against open invoices or bills',
      'Idempotency key prevents accidental double-posting',
      'Updates customer/supplier balance and invoice status live',
    ],
    docBadge: 'PAYMENT RECEIPT',
    docNumber: 'PAY-2026-0094',
    docDate: '04 Dec 2026',
    partyLabel: 'Received From',
    partyName: 'Apex Enterprises (Sample)',
    partyMeta: 'Method: UPI · Ref #UPI-664219',
    placeOfSupply: 'Allocated to INV-2026-0142',
    columns: ['Reference', 'Invoice Total', 'Applied', 'Remaining'],
    rows: [
      ['INV-2026-0142', '₹15,694.00', '₹15,694.00', '₹0.00 (Paid)'],
    ],
    summaryRows: [
      { label: 'Payment Direction', value: 'Incoming Receipt' },
      { label: 'Amount Received', value: '₹15,694.00', bold: true },
    ],
    footerNote: 'Idempotent ledger entry verified',
  },
  {
    id: 'credit-note',
    label: 'Credit Note',
    category: 'Returns & Adjustments',
    icon: RotateCcw,
    title: 'Sales Return & Credit Note',
    description:
      'Process customer returns against finalized invoices, distinguishing saleable restock vs damaged goods, and issue accurate credit notes.',
    benefits: [
      'Saleable returns restore warehouse inventory automatically',
      'Damaged returns record audit entries without polluting sellable stock',
      'Validates return quantities against originally billed quantities',
      'Applies issued credit notes cleanly to open customer balances',
    ],
    docBadge: 'CREDIT NOTE (APPLIED)',
    docNumber: 'CN-2026-0011',
    docDate: '04 Dec 2026',
    partyLabel: 'Issued To',
    partyName: 'Bright Office Solutions (Sample)',
    partyMeta: 'Against Invoice: INV-2026-0110',
    placeOfSupply: 'Condition: Saleable Restock',
    columns: ['Returned Item', 'Qty', 'Condition', 'Credit Value'],
    rows: [
      ['Wireless Mouse', '2 PCS', 'Saleable', '₹1,770.00'],
    ],
    summaryRows: [
      { label: 'Stock Restored', value: '+2 PCS (Main Warehouse)' },
      { label: 'Credit Note Value', value: '₹1,770.00', bold: true },
    ],
    footerNote: 'Customer ledger credit automatically applied',
  },
  {
    id: 'debit-note',
    label: 'Debit Note & Return',
    category: 'Returns & Adjustments',
    icon: RotateCcw,
    title: 'Purchase Return & Debit Note',
    description:
      'Return defective or excess items to suppliers, deduct warehouse stock cleanly, and apply resulting debit notes against unpaid bills.',
    benefits: [
      'Ties directly to original supplier purchase bill lines',
      'Deducts returned stock quantities from source warehouse',
      'Issues supplier debit notes with remaining balance tracking',
      'Applies credit toward pending supplier payables',
    ],
    docBadge: 'DEBIT NOTE',
    docNumber: 'DN-2026-0007',
    docDate: '04 Dec 2026',
    partyLabel: 'Issued To Supplier',
    partyName: 'Prime Hardware Wholesale (Sample)',
    partyMeta: 'Ref Bill: PUR-2026-0035',
    placeOfSupply: 'Reason: Transit Defect',
    columns: ['Returned Item', 'Qty', 'Unit Cost', 'Debit Value'],
    rows: [
      ['Wired Keyboard', '2 PCS', '₹680 + 18% Tax', '₹1,604.80'],
    ],
    summaryRows: [
      { label: 'Warehouse Adjustment', value: '-2 PCS deducted' },
      { label: 'Debit Note Total', value: '₹1,604.80', bold: true },
    ],
    footerNote: 'Reduces payable balance on supplier bill cleanly',
  },
];

export function DocumentShowcase() {
  const [selectedId, setSelectedId] = useState<string>(DOCUMENTS[0].id);
  const activeDoc = DOCUMENTS.find((d) => d.id === selectedId) ?? DOCUMENTS[0];

  return (
    <section
      id="document-showcase"
      className="py-16 lg:py-24 bg-surface-bg border-b border-line scroll-mt-20"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mb-10">
          <p className="border-l-2 border-brand pl-3 text-xs font-mono uppercase tracking-[0.14em] text-ink-secondary mb-2.5">
            01 / Interactive Document Showcase
          </p>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-ink tracking-tight">
            Every Business Document. One Connected Workflow.
          </h2>
          <p className="mt-3 text-sm sm:text-base text-ink-secondary leading-relaxed">
            Create, manage and convert business documents while keeping your inventory and transactions
            connected.
          </p>
        </div>

        {/* 3-Column Interactive Showcase */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Document Selector */}
          <div className="lg:col-span-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2.5 px-1">
              Supported Documents ({DOCUMENTS.length})
            </p>
            <div
              role="tablist"
              aria-label="LedgerFlow Document Types"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1.5"
            >
              {DOCUMENTS.map((doc) => {
                const Icon = doc.icon;
                const isSelected = doc.id === activeDoc.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedId(doc.id)}
                    className={`w-full text-left px-3 py-2.5 rounded-md border text-xs sm:text-sm font-medium flex items-center gap-2.5 transition-colors ${
                      isSelected
                        ? 'bg-surface border-brand text-brand'
                        : 'bg-transparent border-transparent text-ink-secondary hover:bg-surface hover:border-line hover:text-ink'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{doc.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* CENTER: Active Document Details & Benefits */}
          <div className="lg:col-span-4 bg-surface border border-line rounded-md p-6 min-h-[420px] flex flex-col justify-between transition-colors duration-150">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-line">
                <span className="border-l-2 border-brand pl-2.5 text-[11px] font-mono uppercase tracking-[0.12em] text-ink-secondary">
                  {activeDoc.category}
                </span>
                <span className="text-[11px] font-mono text-ink-muted">Verified</span>
              </div>

              <h3 className="text-xl font-semibold text-ink">{activeDoc.title}</h3>
              <p className="text-sm text-ink-secondary leading-relaxed">{activeDoc.description}</p>

              <div className="pt-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted mb-2.5">
                  Key Capabilities
                </p>
                <ul className="space-y-2.5">
                  {activeDoc.benefits.map((benefit) => (
                    <li key={benefit} className="flex items-start gap-2.5 text-sm text-ink">
                      <CheckCircle2
                        className="h-4 w-4 text-brand shrink-0 mt-0.5"
                        strokeWidth={1.75}
                      />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="pt-6 mt-6 border-t border-line flex items-center justify-between gap-3">
              <Link
                to="/register"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
              >
                Create {activeDoc.label} in LedgerFlow
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          {/* RIGHT: Crisp Light-Neutral Realistic Document Sheet Preview */}
          <div className="lg:col-span-5 bg-[#FFFFFF] text-[#17212B] border border-[#DCE3E9] rounded-md p-5 sm:p-6 min-h-[420px] flex flex-col justify-between">
            <div className="space-y-4">
              {/* Document Sheet Header */}
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#DCE3E9]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <LedgerFlowLogo size="sm" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#17212B] truncate">
                      Hardware Shop (Illustrative Sample)
                    </p>
                    <p className="text-[10px] text-[#657180] truncate">
                      GSTIN: 29DEMO0000A1Z5 · Karnataka
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="inline-block px-2 py-0.5 rounded bg-[#EAF1F6] text-[#183B56] text-[10px] font-semibold tracking-wide">
                    {activeDoc.docBadge}
                  </span>
                  <p className="text-xs font-semibold text-[#17212B] mt-1">{activeDoc.docNumber}</p>
                  <p className="text-[10px] text-[#657180]">Date: {activeDoc.docDate}</p>
                </div>
              </div>

              {/* Party Block */}
              <div className="flex flex-wrap justify-between gap-3 text-xs bg-[#F5F7FA] border border-[#DCE3E9] rounded-lg p-3">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-[#657180] font-semibold">
                    {activeDoc.partyLabel}
                  </p>
                  <p className="font-semibold text-[#17212B] mt-0.5">{activeDoc.partyName}</p>
                  <p className="text-[11px] text-[#657180] mt-0.5">{activeDoc.partyMeta}</p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-[10px] uppercase tracking-wider text-[#657180] font-semibold">
                    Reference
                  </p>
                  <p className="text-[11px] font-medium text-[#17212B] mt-0.5">
                    {activeDoc.placeOfSupply}
                  </p>
                </div>
              </div>

              {/* Line Items Table */}
              <div className="overflow-x-auto border border-[#DCE3E9] rounded-lg">
                <table className="w-full text-[11px] text-left border-collapse">
                  <thead className="bg-[#F5F7FA] text-[#657180] border-b border-[#DCE3E9]">
                    <tr>
                      <th className="py-2 px-2.5 font-semibold">{activeDoc.columns[0]}</th>
                      <th className="py-2 px-2 font-semibold text-right">{activeDoc.columns[1]}</th>
                      <th className="py-2 px-2 font-semibold text-right">{activeDoc.columns[2]}</th>
                      <th className="py-2 px-2.5 font-semibold text-right">{activeDoc.columns[3]}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3E9]">
                    {activeDoc.rows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 px-2.5 font-medium text-[#17212B]">{row[0]}</td>
                        <td className="py-2.5 px-2 text-right text-[#657180] whitespace-nowrap">{row[1]}</td>
                        <td className="py-2.5 px-2 text-right text-[#657180] whitespace-nowrap">{row[2]}</td>
                        <td className="py-2.5 px-2.5 text-right font-semibold text-[#17212B] whitespace-nowrap">
                          {row[3]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Totals & Terms Footer */}
            <div className="pt-4 mt-4 border-t border-[#DCE3E9] space-y-2">
              <div className="space-y-1 text-xs max-w-[240px] ml-auto">
                {activeDoc.summaryRows.map((sr) => (
                  <div
                    key={sr.label}
                    className={`flex justify-between gap-4 ${
                      sr.bold
                        ? 'pt-1.5 border-t border-[#DCE3E9] font-semibold text-[#17212B] text-sm'
                        : 'text-[#657180]'
                    }`}
                  >
                    <span>{sr.label}</span>
                    <span className={sr.bold ? 'text-[#183B56]' : 'text-[#17212B]'}>
                      {sr.value}
                    </span>
                  </div>
                ))}
              </div>
              <div className="pt-2 flex items-center justify-between text-[10px] text-[#657180] border-t border-dashed border-[#DCE3E9]">
                <span>{activeDoc.footerNote}</span>
                <span>Illustrative Preview</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
