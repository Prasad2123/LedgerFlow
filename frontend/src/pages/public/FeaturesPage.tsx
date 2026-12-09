import {
  BarChart3,
  Boxes,
  FileText,
  Shield,
  ShoppingBag,
  Warehouse,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { FEATURES_MEGA_GROUPS } from '../../config/navigationCatalog';
import { usePageSeo } from '../../utils/seo';

const SECTION_ICONS: Record<string, typeof Boxes> = {
  inventory: Boxes,
  billing: FileText,
  purchases: ShoppingBag,
  warehouses: Warehouse,
  reports: BarChart3,
  team: Shield,
};

const SECTIONS = [
  {
    id: 'inventory',
    icon: Boxes,
    title: 'Inventory & Stock Control',
    summary: 'Real-time item tracking with SKU and EAN-13 barcode lookup across your entire product catalog.',
    bullets: [
      'Product variants, attributes, units of measure, and category grouping',
      'Minimum reorder level tracking with low-stock notifications',
      'Batch and expiry date tracking with optional blocking of expired batch sales',
      'Physical stock count sessions with approval workflow before posting variances',
    ],
  },
  {
    id: 'billing',
    icon: FileText,
    title: 'Sales Invoicing & GST Billing',
    summary: 'Generate draft or finalized invoices with accurate intra-state CGST/SGST and inter-state IGST calculation.',
    bullets: [
      'Quotations and Sales Orders with one-click conversion into finalized invoices',
      'Decimal-precision line totals, per-line discounts, tax-inclusive or exclusive rates',
      'Customer-specific price lists, sales returns, and credit note allocations',
      'Payment receipt recording with idempotent transaction safety',
    ],
  },
  {
    id: 'purchases',
    icon: ShoppingBag,
    title: 'Purchase Orders, GRNs & Supplier Bills',
    summary: 'Manage vendor procurement cleanly from purchase order to warehouse receipt and bill settlement.',
    bullets: [
      'Raise purchase orders linked to suppliers and destination warehouses',
      'Record goods receipts (GRNs) tracking both received and damaged quantities',
      'Automatic weighted moving average cost updates across inward stock receipts',
      'Purchase returns, debit notes, and supplier balance ledgers',
    ],
  },
  {
    id: 'warehouses',
    icon: Warehouse,
    title: 'Multi-Warehouse Stock & Transfers',
    summary: 'Operate multiple store counters and storage hubs from one centralized organization account.',
    bullets: [
      'Separate Main Warehouse and branch/store stock visibility',
      'Dispatched in-transit transfer tracking before receiving stock at destination',
      'Cancellation rollback restoring stock cleanly if a transfer is cancelled mid-transit',
    ],
  },
  {
    id: 'team',
    icon: Shield,
    title: 'Employee Accounts & Role Permissions',
    summary: 'Every staff member signs in with individual credentials while working on shared business inventory.',
    bullets: [
      'Sequential per-organization employee codes (EMP-0001, EMP-0002, ...)',
      'Server-side role enforcement across Cashier, Stock Manager, Accountant, Manager, and Owner roles',
      'Temporary password assignment with mandatory first-login password update',
      'Instant deactivation control and protection of sensitive owner financial reports',
    ],
  },
  {
    id: 'reports',
    icon: BarChart3,
    title: 'Business Reports & Data Import',
    summary: 'Monitor sales, tax summaries, stock valuation, ageing dues, and import master data via CSV.',
    bullets: [
      'Sales, customer, product margin, purchase, and GST tax summary reports with CSV export',
      'Receivables & payables ageing reports and operating expense tracking',
      'Transactional CSV import wizard for products, customers, suppliers, and opening stock',
    ],
  },
];

export function FeaturesPage() {
  usePageSeo({
    title: 'Features — LedgerFlow',
    description:
      'Explore inventory control, GST invoicing, purchase orders, GRNs, multi-warehouse transfers, team roles, and business reports in LedgerFlow.',
    canonicalPath: '/features',
  });

  return (
    <div className="bg-surface-bg">
      <section className="bg-surface border-b border-line py-14">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <h1 className="text-3xl sm:text-4xl font-semibold text-ink tracking-tight">
            Features Built for Inventory &amp; Billing Operations
          </h1>
          <p className="mt-3 text-base text-ink-secondary max-w-2xl leading-relaxed">
            Explore the verified modules included inside LedgerFlow to manage products, warehouses, GST
            billing, vendor purchases, and staff access.
          </p>
        </div>
      </section>

      <section className="py-12">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          {FEATURES_MEGA_GROUPS.map((grp) => {
            const Icon = SECTION_ICONS[grp.sectionId] || Boxes;
            return (
              <div
                key={grp.heading}
                id={grp.sectionId}
                className="scroll-mt-24 bg-surface border border-line rounded-xl p-6 sm:p-8 shadow-card"
              >
                <div className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-lg bg-brand text-brand-on flex items-center justify-center shrink-0">
                    <Icon className="h-5 w-5" strokeWidth={1.75} />
                  </div>
                  <div className="space-y-3 flex-1">
                    <h2 className="text-xl font-semibold text-ink">{grp.heading}</h2>
                    <p className="text-sm text-ink-secondary leading-relaxed">{grp.summary}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2">
                      {grp.items.map((item) => {
                        const ItemIcon = item.icon;
                        return (
                          <div
                            key={item.label}
                            className="text-sm text-ink flex items-center gap-2 p-2 rounded-md border border-line bg-surface-subtle/50"
                          >
                            <ItemIcon className="h-4 w-4 text-brand shrink-0" strokeWidth={1.75} />
                            <span>{item.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {SECTIONS.filter((s) => s.id === 'warehouses').map((sec) => {
            const Icon = sec.icon;
            return (
              <div
                key={sec.id}
                id={sec.id}
                className="scroll-mt-24 bg-surface border border-line rounded-xl p-6 sm:p-8 shadow-card"
              >
                <div className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-lg bg-brand text-brand-on flex items-center justify-center shrink-0">
                    <Icon className="h-5 w-5" strokeWidth={1.75} />
                  </div>
                  <div className="space-y-3 flex-1">
                    <h2 className="text-xl font-semibold text-ink">{sec.title}</h2>
                    <p className="text-sm text-ink-secondary leading-relaxed">{sec.summary}</p>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                      {sec.bullets.map((b) => (
                        <li key={b} className="text-sm text-ink flex items-start gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-brand mt-2 shrink-0" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="pb-16">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="bg-surface border border-line rounded-xl p-8 shadow-card">
            <h2 className="text-xl font-semibold text-ink">Ready to organize your workflow?</h2>
            <p className="text-sm text-ink-secondary mt-2 mb-5">
              Set up your organization in minutes and start managing inventory and billing together.
            </p>
            <Link
              to="/register"
              className="inline-flex items-center justify-center px-6 py-2.5 rounded-md bg-brand text-brand-on text-sm font-medium hover:bg-brand-hover"
            >
              Start Free Trial
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
