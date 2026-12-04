import { Link } from 'react-router-dom';
import { usePageSeo } from '../../utils/seo';

export function PrivacyPage() {
  usePageSeo({
    title: 'Privacy Policy — LedgerFlow',
    description: 'How LedgerFlow protects organization inventory, billing records, and authentication credentials.',
    canonicalPath: '/privacy',
  });

  return (
    <div className="bg-surface-bg py-14">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="bg-surface border border-line rounded-xl p-7 sm:p-9 shadow-card space-y-5">
          <h1 className="text-3xl font-semibold text-ink">Privacy Policy</h1>
          <p className="text-sm text-ink-secondary">Last updated: December 2026</p>

          <div className="space-y-4 text-sm text-ink-secondary leading-relaxed">
            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-ink">1. Business &amp; Organization Data Ownership</h2>
              <p>
                All business records—including product catalogs, stock balances, invoices, purchase bills,
                party ledgers, and employee memberships—remain strictly owned by and isolated to your
                registered LedgerFlow organization.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-ink">2. Authentication &amp; Session Handling</h2>
              <p>
                User credentials are authenticated through Supabase Authentication. LedgerFlow stores
                active sessions strictly inside HttpOnly cookies and never stores plaintext user or employee
                passwords in application databases or audit logs.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-ink">3. Partner Enquiry Information</h2>
              <p>
                Information submitted via the Partner With Us form is used solely to review partnership or
                custom pricing enquiries submitted by your organization.
              </p>
            </section>
          </div>

          <div className="pt-4 border-t border-line">
            <Link to="/partners" className="text-sm font-medium text-brand hover:underline">
              Contact us regarding data enquiries
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TermsPage() {
  usePageSeo({
    title: 'Terms of Service — LedgerFlow',
    description: 'Platform usage terms for business owners and authorized staff members on LedgerFlow.',
    canonicalPath: '/terms',
  });

  return (
    <div className="bg-surface-bg py-14">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="bg-surface border border-line rounded-xl p-7 sm:p-9 shadow-card space-y-5">
          <h1 className="text-3xl font-semibold text-ink">Terms of Service</h1>
          <p className="text-sm text-ink-secondary">Last updated: December 2026</p>

          <div className="space-y-4 text-sm text-ink-secondary leading-relaxed">
            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-ink">1. Authorized Business Accounts</h2>
              <p>
                Business Owners control organization configuration, staff onboarding, role permissions,
                and account deactivation. Employees must use their assigned credentials only for authorized
                operations within their organization.
              </p>
            </section>
            <section className="space-y-1.5">
              <h2 className="text-base font-semibold text-ink">2. Tax &amp; Accounting Verification</h2>
              <p>
                LedgerFlow computes GST breakdowns (CGST, SGST, IGST) and stock valuation using configured
                rates and item master settings. Businesses remain responsible for verifying statutory
                registrations, tax rates, and final filings.
              </p>
            </section>
          </div>

          <div className="pt-4 border-t border-line">
            <Link to="/register" className="text-sm font-medium text-brand hover:underline">
              Create your LedgerFlow account
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
