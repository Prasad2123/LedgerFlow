import { CheckCircle2, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePageSeo } from '../../utils/seo';

const INCLUDED_CAPABILITIES = [
  'Complete Business & Organization Onboarding',
  'Products, Variants, Categories, Units & Barcode Lookup',
  'Multi-Warehouse Inventory & Stock Transfers',
  'GST Sales Invoices, Quotations, Orders & Credit Notes',
  'Purchase Orders, GRNs, Bills & Supplier Ledgers',
  'Role-Based Employee Access (Owner, Manager, Cashier, Stock Manager, Accountant)',
  'Business Reports, Stock Valuation & CSV Exports',
];

export function PricingPage() {
  usePageSeo({
    title: 'Pricing | LedgerFlow',
    description:
      'Self-service workspace registration and custom team pricing options for multi-warehouse businesses and partners.',
    canonicalPath: '/pricing',
  });

  return (
    <div className="bg-surface-bg">
      <section className="bg-surface border-b border-line py-14">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <p className="border-l-2 border-brand pl-3 text-xs font-mono uppercase tracking-[0.14em] text-ink-secondary mb-3">
            Plans &amp; Rollout
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold text-ink tracking-tight">
            Transparent Business Pricing
          </h1>
          <p className="mt-3 text-base text-ink-secondary max-w-2xl leading-relaxed">
            Create your LedgerFlow account to get started right away. For custom team licensing,
            multi-branch deployments, or distributor volume plans, reach out to our team directly.
          </p>
        </div>
      </section>

      <section className="py-12 pb-16">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 md:grid-cols-2 border border-line bg-line gap-px">
          <div className="bg-surface p-7 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="border-l-2 border-brand pl-2.5 text-xs font-mono uppercase tracking-[0.12em] text-brand">
                01 / Self-Service Workspace
              </p>
              <h2 className="text-2xl font-semibold text-ink">Start Free Trial</h2>
              <p className="text-sm text-ink-secondary">
                Register your account, configure your business profile, and explore core inventory and GST
                billing workflows immediately.
              </p>
              <ul className="space-y-2 pt-3 border-t border-line">
                {INCLUDED_CAPABILITIES.slice(0, 4).map((item) => (
                  <li key={item} className="text-sm text-ink flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 text-brand shrink-0 mt-0.5" strokeWidth={1.75} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <Link
              to="/register"
              className="w-full py-2.5 text-center rounded-md bg-brand text-brand-on text-sm font-medium hover:bg-brand-hover"
            >
              Create Account
            </Link>
          </div>

          <div className="bg-surface p-7 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="border-l-2 border-line-strong pl-2.5 text-xs font-mono uppercase tracking-[0.12em] text-ink-secondary">
                02 / Tailored Deployment
              </p>
              <h2 className="text-2xl font-semibold text-ink">Contact Us for Pricing</h2>
              <p className="text-sm text-ink-secondary">
                Need multi-location rollout assistance, dedicated onboarding for accounting teams, or
                reseller deployment pricing? Request a custom quote.
              </p>
              <ul className="space-y-2 pt-3 border-t border-line">
                {INCLUDED_CAPABILITIES.slice(4).map((item) => (
                  <li key={item} className="text-sm text-ink flex items-start gap-2">
                    <CheckCircle2 className="h-4 w-4 text-brand shrink-0 mt-0.5" strokeWidth={1.75} />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <Link
              to="/partners"
              className="w-full py-2.5 text-center rounded-md border border-line-strong bg-surface text-sm font-medium text-ink hover:bg-surface-subtle inline-flex items-center justify-center gap-2"
            >
              <Mail className="h-4 w-4" strokeWidth={1.75} />
              Contact Sales &amp; Partners
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
