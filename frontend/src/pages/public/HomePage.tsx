import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { DocumentShowcase } from '../../components/public/DocumentShowcase';
import { ProductPreview } from '../../components/public/ProductPreview';
import { usePageSeo } from '../../utils/seo';

const WORKFLOW_NODES = [
  { label: 'Purchase Order', note: 'Issue supplier orders' },
  { label: 'Goods Receipt', note: 'Verify stock intake' },
  { label: 'Inventory Update', note: 'Live warehouse balance' },
  { label: 'Sales Invoice', note: 'GST / Non-GST billing' },
  { label: 'Payment', note: 'Allocated receipts' },
  { label: 'Reports', note: 'Sales, tax & margin' },
];

const FEATURE_SECTIONS = [
  {
    id: 'inventory-features',
    eyebrow: 'Inventory Operations',
    title: 'Inventory that stays connected',
    subtitle: 'Track stock levels, warehouses, batches, and valuation from a single organization ledger.',
    cards: [
      {
        title: 'Centralized Inventory',
        description: 'Every invoice, purchase bill, and return reads and updates the same real-time catalog.',
      },
      {
        title: 'Multi-Warehouse Stock',
        description: 'Monitor balances across Main Warehouse and branch store locations simultaneously.',
      },
      {
        title: 'Stock Transfers',
        description: 'Dispatch inventory in transit and receive cleanly with cancellation rollback safety.',
      },
      {
        title: 'Batch & Expiry Tracking',
        description: 'Assign lot batches, surface 30-day expiry alerts, and block sales from expired batches.',
      },
      {
        title: 'Barcode Management',
        description: 'Generate internal EAN-13 barcodes and look up products or variants fast during billing.',
      },
      {
        title: 'Stock Valuation',
        description: 'Recalculate weighted moving average cost on receipts and audit stock count variances.',
      },
    ],
  },
  {
    id: 'sales-features',
    eyebrow: 'Billing & Revenue',
    title: 'Faster sales and billing',
    subtitle: 'Move from quote to sales order to GST invoice and payment collection without double entry.',
    cards: [
      {
        title: 'GST Billing',
        description: 'Automatic intra-state CGST/SGST and inter-state IGST calculation with HSN/SAC details.',
      },
      {
        title: 'Quotations',
        description: 'Create itemized estimates with validity dates and convert them cleanly to orders or bills.',
      },
      {
        title: 'Sales Orders',
        description: 'Confirm customer commitments and fulfill ordered units partially or in full.',
      },
      {
        title: 'Invoice Management',
        description: 'Draft, finalize, Print / PDF, record sales returns, and issue applied credit notes.',
      },
      {
        title: 'Customer Management',
        description: 'Maintain customer credit limits, price lists, billing details, and overdue ageing.',
      },
      {
        title: 'Payment Tracking',
        description: 'Allocate partial or full customer receipts safely with idempotency protection.',
      },
    ],
  },
  {
    id: 'purchase-features',
    eyebrow: 'Procurement',
    title: 'Complete purchase operations',
    subtitle: 'Keep supplier orders, physical receipts, damaged item exclusions, and vendor payables aligned.',
    cards: [
      {
        title: 'Purchase Management',
        description: 'Create draft or received supplier bills updating stock balances and input GST.',
      },
      {
        title: 'Purchase Orders',
        description: 'Issue vendor purchase orders with destination warehouse and expected delivery dates.',
      },
      {
        title: 'Supplier Management',
        description: 'Organize vendor contacts, GSTIN, credit terms, and supplier balance ledgers.',
      },
      {
        title: 'Goods Receipts',
        description: 'Inspect received vs damaged units before creating supplier bills automatically.',
      },
      {
        title: 'Purchase Returns',
        description: 'Return damaged or excess items cleanly from billed receipts.',
      },
      {
        title: 'Debit Notes',
        description: 'Generate supplier debit notes and adjust remaining vendor payable balances.',
      },
    ],
  },
  {
    id: 'reporting-features',
    eyebrow: 'Analytics & Accounts',
    title: 'Know your business',
    subtitle: 'Access live operational metrics, expense tracking, party ledgers, and exportable business reports.',
    cards: [
      {
        title: 'Business Dashboard',
        description: 'Review sales, cash collections, stock alerts, and approvals across custom date presets.',
      },
      {
        title: 'Sales Reports',
        description: 'Analyze invoice totals, product margins, customer revenue, and CSV exports.',
      },
      {
        title: 'Purchase Reports',
        description: 'Track period purchases, GST tax summaries, and supplier outstanding dues.',
      },
      {
        title: 'Inventory Reports',
        description: 'Monitor stock valuation by warehouse, low-stock lists, dead stock, and near-expiry lots.',
      },
      {
        title: 'Expense Tracking',
        description: 'Record operating expenses by category with approval status and profit impact.',
      },
      {
        title: 'Ledgers & Ageing',
        description: 'Track customer receivables and supplier payables with bucketed overdue breakdowns.',
      },
    ],
  },
  {
    id: 'team-features',
    eyebrow: 'Security & Governance',
    title: 'Team collaboration and security',
    subtitle: 'Assign cashiers and stock managers to shared business stock while protecting sensitive finances.',
    cards: [
      {
        title: 'Employee Accounts',
        description: 'Issue individual logins and sequential Employee IDs (EMP-0001) inside your team.',
      },
      {
        title: 'Role-Based Access',
        description: 'Assign Cashier, Stock Manager, Accountant, Manager, or custom permission roles.',
      },
      {
        title: 'Shared Organization Inventory',
        description: 'Employees operate directly on the business owner catalog without duplicated copies.',
      },
      {
        title: 'Organization Isolation',
        description: 'Multi-tenant membership enforcement and PostgreSQL row isolation keep businesses separated.',
      },
      {
        title: 'Activity Tracking',
        description: 'Record key inventory, invoice, permission, and credential reset audit entries.',
      },
      {
        title: 'Secure Authentication',
        description: 'Supabase Auth verification, HttpOnly session cookies, and mandatory first-login password change.',
      },
    ],
  },
];

const HOME_INDUSTRIES = [
  { name: 'Retail Stores', desc: 'Fast counter billing, SKU/barcode lookup, and daily collection tracking.' },
  { name: 'Wholesale Businesses', desc: 'Custom price lists, credit limits, and receivables ageing.' },
  { name: 'Distributors', desc: 'Multi-warehouse stock transfers and sales order fulfillment.' },
  { name: 'Manufacturing', desc: 'Purchase orders, goods receipts, batches, and weighted average cost.' },
  { name: 'Electronics', desc: 'HSN codes, high-SKU catalogs, returns, and warranty batch tracking.' },
  { name: 'Hardware & Sanitary', desc: 'Multi-unit measures, branch stores, and supplier payables.' },
  { name: 'Garments & Textiles', desc: 'Size and color product variants with stock count audits.' },
  { name: 'Furniture', desc: 'Quotations converted to partial invoices with balance due tracking.' },
  { name: 'Mobile Retailers', desc: 'Barcode lookups, GST tax receipts, and cashier access control.' },
  { name: 'Pharma & General Trading', desc: 'Batch expiry alerts with automated blocking of expired lot sales.' },
];

export function HomePage() {
  usePageSeo({
    title: 'LedgerFlow',
    description:
      'Manage inventory, purchases, billing, GST invoices, multi-warehouse stock, and employee permissions in one connected LedgerFlow workspace.',
    canonicalPath: '/',
  });

  return (
    <div>
      {/* Full-Viewport Hero Section */}
      <section className="bg-surface border-b border-line lg:min-h-[calc(100vh-var(--navbar-height))] flex items-center">
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6 lg:space-y-7">
              <p className="border-l-2 border-brand pl-3 text-xs font-mono uppercase tracking-[0.14em] text-ink-secondary">
                Inventory, GST Billing &amp; Multi-Warehouse Control
              </p>

              <h1 className="text-3xl sm:text-5xl xl:text-[3.35rem] font-semibold text-ink tracking-tight leading-[1.09]">
                Everything Your Business Needs.{' '}
                <span className="block text-brand mt-1.5">Inventory to Invoice.</span>
              </h1>

              <p className="text-base sm:text-lg lg:text-[1.1875rem] text-ink-secondary leading-relaxed max-w-xl">
                Manage inventory, purchases, billing, GST invoices and multi-warehouse operations from
                one connected ledger.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 h-12 px-7 rounded-md bg-brand text-brand-on text-sm sm:text-base font-medium hover:bg-brand-hover whitespace-nowrap transition-colors"
                >
                  Start Free Trial
                  <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                </Link>
                <Link
                  to="/features"
                  className="inline-flex items-center gap-2 h-12 px-6 rounded-md border border-line-strong bg-surface text-sm sm:text-base font-medium text-ink hover:bg-surface-subtle whitespace-nowrap transition-colors"
                >
                  Explore Features
                </Link>
              </div>

              <div className="pt-3 border-t border-line grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs sm:text-sm text-ink-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-brand shrink-0" strokeWidth={1.75} />
                  Shared org inventory
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-brand shrink-0" strokeWidth={1.75} />
                  GST &amp; Non-GST invoices
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-brand shrink-0" strokeWidth={1.75} />
                  Role-scoped team logins
                </span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <ProductPreview />
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Document Showcase (Immediately after Hero) */}
      <DocumentShowcase />

      {/* Connected Workflow Visual Section */}
      <section className="py-16 lg:py-20 bg-surface border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-10">
            <p className="border-l-2 border-brand pl-3 text-xs font-mono uppercase tracking-[0.14em] text-ink-secondary mb-2.5">
              02 / Workflow Architecture
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
              One Connected Business Workflow.
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-ink-secondary">
              Transactions flow across procurement, warehousing, sales billing, payments, and reporting on
              one shared organization ledger.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 border border-line bg-line gap-px">
            {WORKFLOW_NODES.map((node, index) => (
              <div
                key={node.label}
                className="bg-surface p-4 flex flex-col justify-between"
              >
                <div>
                  <span className="text-xs font-mono text-ink-muted block mb-2">
                    0{index + 1}
                  </span>
                  <h3 className="text-sm font-semibold text-ink">{node.label}</h3>
                  <p className="text-xs text-ink-secondary mt-1">{node.note}</p>
                </div>
                {index < WORKFLOW_NODES.length - 1 && (
                  <div className="hidden lg:flex items-center gap-1 mt-4 pt-2 border-t border-line text-[11px] font-mono text-brand">
                    <span>Next step</span>
                    <ArrowRight className="h-3 w-3" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5 Feature Sections */}
      {FEATURE_SECTIONS.map((sec, idx) => (
        <section
          key={sec.id}
          id={sec.id}
          className={`py-14 lg:py-16 border-b border-line ${
            idx % 2 === 0 ? 'bg-surface-bg' : 'bg-surface'
          }`}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
              <div className="max-w-2xl">
                <p className="border-l-2 border-brand pl-3 text-xs font-mono uppercase tracking-[0.14em] text-ink-secondary mb-2">
                  0{idx + 3} / {sec.eyebrow}
                </p>
                <h2 className="text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
                  {sec.title}
                </h2>
                <p className="mt-2 text-sm sm:text-base text-ink-secondary">{sec.subtitle}</p>
              </div>
              <Link to="/features" className="text-sm font-medium text-brand hover:underline shrink-0">
                View module details
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 border border-line bg-line gap-px">
              {sec.cards.map((card, cardIdx) => (
                <div
                  key={card.title}
                  className={`p-5 flex flex-col justify-start ${
                    idx % 2 === 0 ? 'bg-surface' : 'bg-surface-bg'
                  }`}
                >
                  <span className="text-[11px] font-mono text-ink-muted mb-2">
                    0{cardIdx + 1}
                  </span>
                  <h3 className="text-base font-semibold text-ink mb-1.5">{card.title}</h3>
                  <p className="text-sm text-ink-secondary leading-relaxed">{card.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      ))}

      {/* Industries Section */}
      <section className="py-16 bg-surface border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div className="max-w-2xl">
              <p className="border-l-2 border-brand pl-3 text-xs font-mono uppercase tracking-[0.14em] text-ink-secondary mb-2">
                08 / Industries We Serve
              </p>
              <h2 className="text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
                Built for Inventory-Driven Teams
              </h2>
              <p className="mt-2 text-sm sm:text-base text-ink-secondary">
                Clean operational tools adaptable across retail shops, wholesale distributors, warehouses,
                and trading businesses.
              </p>
            </div>
            <Link to="/industries" className="text-sm font-medium text-brand hover:underline shrink-0">
              Explore all industries
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 border border-line bg-line gap-px">
            {HOME_INDUSTRIES.map((ind, indIdx) => (
              <Link
                key={ind.name}
                to="/industries"
                className="p-4 bg-surface-bg hover:bg-surface-subtle transition-colors flex flex-col justify-between space-y-2"
              >
                <span className="text-[11px] font-mono text-ink-muted">
                  {String(indIdx + 1).padStart(2, '0')}
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-ink">{ind.name}</h3>
                  <p className="text-xs text-ink-secondary mt-1 leading-relaxed">{ind.desc}</p>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Transparent Pricing Preview */}
      <section className="py-16 bg-surface-bg border-b border-line">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-surface border border-line rounded-md p-7 sm:p-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="border-l-2 border-brand pl-3 text-xs font-mono uppercase tracking-[0.14em] text-ink-secondary">
                Transparent Business Onboarding
              </p>
              <h2 className="text-2xl font-semibold text-ink">
                Start Today or Request Custom Team Pricing
              </h2>
              <p className="text-sm text-ink-secondary leading-relaxed">
                Register directly for immediate self-service workspace setup, or connect with our team for
                custom multi-branch rollout and partner deployments.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                to="/pricing"
                className="px-4 py-2.5 rounded-md border border-line-strong bg-surface text-sm font-medium text-ink hover:bg-surface-subtle"
              >
                Pricing Overview
              </Link>
              <Link
                to="/register"
                className="px-5 py-2.5 rounded-md bg-brand text-brand-on text-sm font-medium hover:bg-brand-hover"
              >
                Start Free Trial
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Final Call to Action */}
      <section className="py-16 bg-surface">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-5">
          <h2 className="text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
            Bring Your Business Operations Together.
          </h2>
          <p className="text-sm sm:text-base text-ink-secondary max-w-xl mx-auto">
            Launch your workspace in minutes or connect with us regarding regional partnerships.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              to="/register"
              className="inline-flex items-center gap-2 h-11 px-6 rounded-md bg-brand text-brand-on text-sm font-medium hover:bg-brand-hover"
            >
              Start Free Trial
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/partners"
              className="inline-flex items-center gap-2 h-11 px-5 rounded-md border border-line-strong bg-surface text-sm font-medium text-ink hover:bg-surface-subtle"
            >
              Partner With Us
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
