import { Link } from 'react-router-dom';
import { usePageSeo } from '../../utils/seo';

export function WhyLedgerFlowPage() {
  usePageSeo({
    title: 'Why LedgerFlow | LedgerFlow',
    description:
      'Discover how shared organization inventory, server-enforced employee permissions, and connected billing workflows streamline operations.',
    canonicalPath: '/why-ledgerflow',
  });

  return (
    <div className="bg-surface-bg">
      <section className="bg-surface border-b border-line py-14">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <p className="border-l-2 border-brand pl-3 text-xs font-mono uppercase tracking-[0.14em] text-ink-secondary mb-3">
            Architecture &amp; Trust
          </p>
          <h1 className="text-3xl sm:text-4xl font-semibold text-ink tracking-tight">
            Why Businesses Switch to LedgerFlow
          </h1>
          <p className="mt-3 text-base text-ink-secondary max-w-2xl leading-relaxed">
            Keep stock balances, billing counters, procurement bills, and team responsibilities accurate in one unified system.
          </p>
        </div>
      </section>

      <section className="py-12">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 md:grid-cols-2 border border-line bg-line gap-px">
          <div className="bg-surface p-6 space-y-2.5">
            <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-ink-muted">01 / Inventory Ledger</p>
            <h2 className="text-lg font-semibold text-ink">Centralized Business Inventory</h2>
            <p className="text-sm text-ink-secondary leading-relaxed">
              Every warehouse, purchase GRN, sales invoice, transfer, and return reads and updates one
              atomic inventory ledger rather than disconnected spreadsheets.
            </p>
          </div>

          <div className="bg-surface p-6 space-y-2.5">
            <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-ink-muted">02 / Multi-Staff Logins</p>
            <h2 className="text-lg font-semibold text-ink">Shared Inventory, Individual Logins</h2>
            <p className="text-sm text-ink-secondary leading-relaxed">
              Employees sign in using their own individual email and password under an EMP ID, accessing the
              business owner&apos;s live catalog without duplicating inventory records.
            </p>
          </div>

          <div id="security" className="scroll-mt-24 bg-surface p-6 space-y-2.5">
            <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-ink-muted">03 / Access Isolation</p>
            <h2 className="text-lg font-semibold text-ink">Server-Enforced Permissions &amp; Tenant Isolation</h2>
            <p className="text-sm text-ink-secondary leading-relaxed">
              Cashiers and Stock Managers operate within authorized workflows while owner profit metrics,
              company expenses, purchase cost margins, and administrative settings stay protected server-side.
            </p>
          </div>

          <div className="bg-surface p-6 space-y-2.5">
            <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-ink-muted">04 / Decimal Precision</p>
            <h2 className="text-lg font-semibold text-ink">Accurate Decimal Tax &amp; Cost Accounting</h2>
            <p className="text-sm text-ink-secondary leading-relaxed">
              Decimal arithmetic across GST tax breakdowns, weighted moving average stock valuation, credit/debit
              notes, and payment allocations eliminates rounding drift.
            </p>
          </div>
        </div>
      </section>

      <section className="pb-16">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="bg-surface border border-line rounded-md p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-2">
              <h2 className="text-xl font-semibold text-ink">Designed for Daily Reliability</h2>
              <p className="text-sm text-ink-secondary font-mono">
                Audit trail logging | Light &amp; Dark workspace | CSV master import &amp; export
              </p>
            </div>
            <Link
              to="/register"
              className="px-6 py-2.5 rounded-md bg-brand text-brand-on text-sm font-medium hover:bg-brand-hover shrink-0"
            >
              Start Free Trial
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
