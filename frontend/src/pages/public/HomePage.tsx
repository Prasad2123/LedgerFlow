import {
  Activity,
  ArrowRight,
  BarChart3,
  Barcode,
  Boxes,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  KeyRound,
  LayoutDashboard,
  Lock,
  Package,
  Receipt,
  RotateCcw,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { DocumentShowcase } from '../../components/public/DocumentShowcase';
import { ProductPreview } from '../../components/public/ProductPreview';
import { usePageSeo } from '../../utils/seo';

const HERO_PHRASES = [
  'Inventory to Invoice.',
  'Purchases to GST.',
  'Warehouses to Teams.',
];

const WORKFLOW_NODES = [
  { label: 'Purchase Order', note: 'Issue supplier orders', icon: ClipboardList },
  { label: 'Goods Receipt', note: 'Verify stock intake', icon: ClipboardCheck },
  { label: 'Inventory Update', note: 'Live warehouse balance', icon: Boxes },
  { label: 'Sales Invoice', note: 'GST / Non-GST billing', icon: FileText },
  { label: 'Payment', note: 'Allocated receipts', icon: CreditCard },
  { label: 'Reports', note: 'Sales, tax & margin', icon: BarChart3 },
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
        icon: Package,
      },
      {
        title: 'Multi-Warehouse Stock',
        description: 'Monitor balances across Main Warehouse and branch store locations simultaneously.',
        icon: Warehouse,
      },
      {
        title: 'Stock Transfers',
        description: 'Dispatch inventory in transit and receive cleanly with cancellation rollback safety.',
        icon: Truck,
      },
      {
        title: 'Batch & Expiry Tracking',
        description: 'Assign lot batches, surface 30-day expiry alerts, and block sales from expired batches.',
        icon: CalendarClock,
      },
      {
        title: 'Barcode Management',
        description: 'Generate internal EAN-13 barcodes and look up products or variants fast during billing.',
        icon: Barcode,
      },
      {
        title: 'Stock Valuation',
        description: 'Recalculate weighted moving average cost on receipts and audit stock count variances.',
        icon: ClipboardCheck,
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
        icon: FileText,
      },
      {
        title: 'Quotations',
        description: 'Create itemized estimates with validity dates and convert them cleanly to orders or bills.',
        icon: FileSpreadsheet,
      },
      {
        title: 'Sales Orders',
        description: 'Confirm customer commitments and fulfill ordered units partially or in full.',
        icon: ClipboardList,
      },
      {
        title: 'Invoice Management',
        description: 'Draft, finalize, Print / PDF, record sales returns, and issue applied credit notes.',
        icon: FileCheck2,
      },
      {
        title: 'Customer Management',
        description: 'Maintain customer credit limits, price lists, billing details, and overdue ageing.',
        icon: Users,
      },
      {
        title: 'Payment Tracking',
        description: 'Allocate partial or full customer receipts safely with idempotency protection.',
        icon: CreditCard,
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
        icon: Receipt,
      },
      {
        title: 'Purchase Orders',
        description: 'Issue vendor purchase orders with destination warehouse and expected delivery dates.',
        icon: ShoppingBag,
      },
      {
        title: 'Supplier Management',
        description: 'Organize vendor contacts, GSTIN, credit terms, and supplier balance ledgers.',
        icon: Truck,
      },
      {
        title: 'Goods Receipts',
        description: 'Inspect received vs damaged units before creating supplier bills automatically.',
        icon: ClipboardCheck,
      },
      {
        title: 'Purchase Returns',
        description: 'Return damaged or excess items cleanly from billed receipts.',
        icon: RotateCcw,
      },
      {
        title: 'Debit Notes',
        description: 'Generate supplier debit notes and adjust remaining vendor payable balances.',
        icon: FileText,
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
        icon: LayoutDashboard,
      },
      {
        title: 'Sales Reports',
        description: 'Analyze invoice totals, product margins, customer revenue, and CSV exports.',
        icon: BarChart3,
      },
      {
        title: 'Purchase Reports',
        description: 'Track period purchases, GST tax summaries, and supplier outstanding dues.',
        icon: ShoppingBag,
      },
      {
        title: 'Inventory Reports',
        description: 'Monitor stock valuation by warehouse, low-stock lists, dead stock, and near-expiry lots.',
        icon: Boxes,
      },
      {
        title: 'Expense Tracking',
        description: 'Record operating expenses by category with approval status and profit impact.',
        icon: Receipt,
      },
      {
        title: 'Ledgers & Ageing',
        description: 'Track customer receivables and supplier payables with bucketed overdue breakdowns.',
        icon: Activity,
      },
    ],
  },
  {
    id: 'team-features',
    eyebrow: 'Security & Governance',
    title: 'Team collaboration and security',
    subtitle: 'Empower cashiers and stock managers on shared business stock while protecting sensitive finances.',
    cards: [
      {
        title: 'Employee Accounts',
        description: 'Issue individual logins and sequential Employee IDs (EMP-0001) inside your team.',
        icon: Users,
      },
      {
        title: 'Role-Based Access',
        description: 'Assign Cashier, Stock Manager, Accountant, Manager, or custom permission roles.',
        icon: Shield,
      },
      {
        title: 'Shared Organization Inventory',
        description: 'Employees operate directly on the business owner catalog without duplicated copies.',
        icon: Building2,
      },
      {
        title: 'Organization Isolation',
        description: 'Multi-tenant membership enforcement and PostgreSQL row isolation keep businesses separated.',
        icon: Lock,
      },
      {
        title: 'Activity Tracking',
        description: 'Record key inventory, invoice, permission, and credential reset audit entries.',
        icon: Activity,
      },
      {
        title: 'Secure Authentication',
        description: 'Supabase Auth verification, HttpOnly session cookies, and mandatory first-login password change.',
        icon: KeyRound,
      },
    ],
  },
];

const HOME_INDUSTRIES = [
  { name: 'Retail Stores', desc: 'Fast counter billing, SKU/barcode lookup, and daily collection tracking.', icon: Store },
  { name: 'Wholesale Businesses', desc: 'Custom price lists, credit limits, and receivables ageing.', icon: Boxes },
  { name: 'Distributors', desc: 'Multi-warehouse stock transfers and sales order fulfillment.', icon: Truck },
  { name: 'Manufacturing', desc: 'Purchase orders, goods receipts, batches, and weighted average cost.', icon: Building2 },
  { name: 'Electronics', desc: 'HSN codes, high-SKU catalogs, returns, and warranty batch tracking.', icon: Package },
  { name: 'Hardware & Sanitary', desc: 'Multi-unit measures, branch stores, and supplier payables.', icon: Warehouse },
  { name: 'Garments & Textiles', desc: 'Size and color product variants with stock count audits.', icon: ShoppingBag },
  { name: 'Furniture', desc: 'Quotations converted to partial invoices with balance due tracking.', icon: FileText },
  { name: 'Mobile Retailers', desc: 'Barcode lookups, GST tax receipts, and cashier access control.', icon: Barcode },
  { name: 'Pharma & General Trading', desc: 'Batch expiry alerts with automated blocking of expired lot sales.', icon: CalendarClock },
];

export function HomePage() {
  usePageSeo({
    title: 'LedgerFlow',
    description:
      'Manage inventory, purchases, billing, GST invoices, multi-warehouse stock, and employee permissions in one connected LedgerFlow workspace.',
    canonicalPath: '/',
  });

  const [phraseIdx, setPhraseIdx] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPhraseIdx((prev) => (prev + 1) % HERO_PHRASES.length);
    }, 3500);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div>
      {/* Full-Viewport Hero Section */}
      <section className="bg-surface border-b border-line lg:min-h-[calc(100vh-var(--navbar-height))] flex items-center">
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6 lg:space-y-7 lf-animate-fade-up">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-line bg-surface-bg text-xs sm:text-sm font-medium text-brand">
                <ShieldCheck className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>Inventory, GST Billing &amp; Multi-Warehouse Control</span>
              </div>

              <h1 className="text-3xl sm:text-5xl xl:text-[3.35rem] font-semibold text-ink tracking-tight leading-[1.09]">
                Everything Your Business Needs.{' '}
                <span className="block text-brand mt-1.5 min-h-[1.2em] overflow-hidden">
                  <span key={HERO_PHRASES[phraseIdx]} className="inline-block lf-animate-phrase">
                    {HERO_PHRASES[phraseIdx]}
                  </span>
                </span>
              </h1>

              <p className="text-base sm:text-lg lg:text-[1.1875rem] text-ink-secondary leading-relaxed max-w-xl">
                Manage inventory, purchases, billing, GST invoices and business operations through one
                intelligent workspace.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 h-12 px-7 rounded-md bg-brand text-brand-on text-sm sm:text-base font-medium hover:bg-brand-hover whitespace-nowrap transition-colors shadow-card"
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

              <div className="pt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs sm:text-sm text-ink-secondary">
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

            <div className="lg:col-span-6 lf-animate-fade-up-delayed">
              <ProductPreview />
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Document Showcase (Immediately after Hero) */}
      <DocumentShowcase />

      {/* Connected Workflow Visual Section (Phase 8) */}
      <section className="py-16 lg:py-20 bg-surface border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mx-auto text-center mb-12">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand mb-2">
              Why LedgerFlow
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
              One Connected Business Workflow.
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-ink-secondary">
              Transactions flow across procurement, warehousing, sales billing, payments, and reporting on
              one shared organization source of truth.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-stretch relative">
            {WORKFLOW_NODES.map((node, index) => {
              const Icon = node.icon;
              return (
                <div
                  key={node.label}
                  className="bg-surface-bg border border-line rounded-lg p-4 flex flex-col justify-between relative hover:border-brand transition-colors"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="w-9 h-9 rounded-lg bg-brand text-brand-on flex items-center justify-center">
                        <Icon className="h-4 w-4" strokeWidth={1.75} />
                      </div>
                      <span className="text-[11px] font-semibold text-ink-muted">
                        0{index + 1}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-ink">{node.label}</h3>
                    <p className="text-xs text-ink-secondary mt-1">{node.note}</p>
                  </div>
                  {index < WORKFLOW_NODES.length - 1 && (
                    <div className="hidden lg:flex items-center gap-1 mt-3 pt-2 border-t border-line text-[10px] font-medium text-brand">
                      <span>Feeds next step</span>
                      <ArrowRight className="h-3 w-3" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5 Feature Card Sections (Phase 6) */}
      {FEATURE_SECTIONS.map((sec, idx) => (
        <section
          key={sec.id}
          id={sec.id}
          className={`py-14 lg:py-16 border-b border-line ${
            idx % 2 === 0 ? 'bg-surface-bg' : 'bg-surface'
          }`}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-9">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-wider text-brand mb-1.5">
                  {sec.eyebrow}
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

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {sec.cards.map((card) => {
                const Icon = card.icon;
                return (
                  <div
                    key={card.title}
                    className={`p-5 rounded-lg border border-line hover:border-brand/70 transition-colors flex flex-col justify-start ${
                      idx % 2 === 0 ? 'bg-surface' : 'bg-surface-bg'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-md bg-brand-light text-brand flex items-center justify-center mb-3.5">
                      <Icon className="h-4 w-4" strokeWidth={1.75} />
                    </div>
                    <h3 className="text-base font-semibold text-ink mb-1.5">{card.title}</h3>
                    <p className="text-sm text-ink-secondary leading-relaxed">{card.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      ))}

      {/* Industries Section (Phase 7) */}
      <section className="py-16 bg-surface border-b border-line">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand mb-1.5">
                Industries We Serve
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {HOME_INDUSTRIES.map((ind) => {
              const Icon = ind.icon;
              return (
                <Link
                  key={ind.name}
                  to="/industries"
                  className="p-4 rounded-lg border border-line bg-surface-bg hover:border-brand transition-colors flex flex-col justify-between space-y-2.5"
                >
                  <div className="w-8 h-8 rounded-md bg-brand-light text-brand flex items-center justify-center">
                    <Icon className="h-4 w-4" strokeWidth={1.75} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-ink">{ind.name}</h3>
                    <p className="text-xs text-ink-secondary mt-1 leading-relaxed">{ind.desc}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* Transparent Pricing Preview */}
      <section className="py-16 bg-surface-bg border-b border-line">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-surface border border-line rounded-xl p-7 sm:p-10 shadow-card flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand">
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
