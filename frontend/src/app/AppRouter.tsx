import React, { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '../layouts/AppLayout';
import { PublicLayout } from '../layouts/PublicLayout';
import { ChangeInitialPasswordPage } from '../pages/auth/ChangeInitialPasswordPage';
import { ForgotPasswordPage } from '../pages/auth/ForgotPasswordPage';
import { LoginPage } from '../pages/auth/LoginPage';
import { OnboardingPage } from '../pages/auth/OnboardingPage';
import { RegisterPage } from '../pages/auth/RegisterPage';
import { ResetPasswordPage } from '../pages/auth/ResetPasswordPage';
import { SessionExpiredPage } from '../pages/auth/SessionExpiredPage';
import { VerifyEmailPage } from '../pages/auth/VerifyEmailPage';
import { ForbiddenPage } from '../pages/errors/ForbiddenPage';
import { MaintenancePage } from '../pages/errors/MaintenancePage';
import { NotFoundPage } from '../pages/errors/NotFoundPage';
import { OfflinePage } from '../pages/errors/OfflinePage';
import { ServerErrorPage } from '../pages/errors/ServerErrorPage';
import { ServiceUnavailablePage } from '../pages/errors/ServiceUnavailablePage';
import { UnauthorizedPage } from '../pages/errors/UnauthorizedPage';
import { ProtectedRoute } from './ProtectedRoute';

function lazyNamed<P extends object>(
  loader: () => Promise<Record<string, unknown>>,
  exportName: string,
) {
  return lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] as React.ComponentType<P> };
  });
}

const HomePage = lazyNamed(() => import('../pages/public/HomePage'), 'HomePage');
const FeaturesPage = lazyNamed(() => import('../pages/public/FeaturesPage'), 'FeaturesPage');
const IndustriesPage = lazyNamed(() => import('../pages/public/IndustriesPage'), 'IndustriesPage');
const WhyLedgerFlowPage = lazyNamed(() => import('../pages/public/WhyLedgerFlowPage'), 'WhyLedgerFlowPage');
const PricingPage = lazyNamed(() => import('../pages/public/PricingPage'), 'PricingPage');
const PartnersPage = lazyNamed(() => import('../pages/public/PartnersPage'), 'PartnersPage');
const PrivacyPage = lazyNamed(() => import('../pages/public/LegalPages'), 'PrivacyPage');
const TermsPage = lazyNamed(() => import('../pages/public/LegalPages'), 'TermsPage');
const SharedDocumentPage = lazyNamed(() => import('../pages/public/SharedDocumentPage'), 'SharedDocumentPage');

const DashboardPage = lazyNamed(() => import('../features/dashboard/DashboardPage'), 'DashboardPage');
const ApprovalsPage = lazyNamed(() => import('../features/approvals/ApprovalsPage'), 'ApprovalsPage');
const CustomersPage = lazyNamed(() => import('../features/customers/CustomersPage'), 'CustomersPage');
const CustomerDetailPage = lazyNamed(() => import('../features/customers/CustomerDetailPage'), 'CustomerDetailPage');
const AgeingPage = lazyNamed(() => import('../features/finance/AgeingPage'), 'AgeingPage');
const ExpensesPage = lazyNamed(() => import('../features/finance/ExpensesPage'), 'ExpensesPage');
const BatchesPage = lazyNamed(() => import('../features/inventory/BatchesPage'), 'BatchesPage');
const StockCountsPage = lazyNamed(() => import('../features/inventory/StockCountsPage'), 'StockCountsPage');
const StockHistoryPage = lazyNamed(() => import('../features/inventory/StockHistoryPage'), 'StockHistoryPage');
const StockOverviewPage = lazyNamed(() => import('../features/inventory/StockOverviewPage'), 'StockOverviewPage');
const TransfersPage = lazyNamed(() => import('../features/inventory/TransfersPage'), 'TransfersPage');
const WarehousesPage = lazyNamed(() => import('../features/inventory/WarehousesPage'), 'WarehousesPage');
const NotificationsPage = lazyNamed(() => import('../features/notifications/NotificationsPage'), 'NotificationsPage');
const PaymentsPage = lazyNamed(() => import('../features/payments/PaymentsPage'), 'PaymentsPage');
const CategoriesUnitsPage = lazyNamed(() => import('../features/products/CategoriesUnitsPage'), 'CategoriesUnitsPage');
const ProductDetailPage = lazyNamed(() => import('../features/products/ProductDetailPage'), 'ProductDetailPage');
const ProductsPage = lazyNamed(() => import('../features/products/ProductsPage'), 'ProductsPage');
const GoodsReceiptsPage = lazyNamed(() => import('../features/purchases/GoodsReceiptsPage'), 'GoodsReceiptsPage');
const PurchaseDetailPage = lazyNamed(() => import('../features/purchases/PurchaseDetailPage'), 'PurchaseDetailPage');
const PurchaseEntryPage = lazyNamed(() => import('../features/purchases/PurchaseEntryPage'), 'PurchaseEntryPage');
const PurchaseOrdersPage = lazyNamed(() => import('../features/purchases/PurchaseOrdersPage'), 'PurchaseOrdersPage');
const PurchaseReturnsPage = lazyNamed(() => import('../features/purchases/PurchaseReturnsPage'), 'PurchaseReturnsPage');
const PurchasesListPage = lazyNamed(() => import('../features/purchases/PurchasesListPage'), 'PurchasesListPage');
const ReportsPage = lazyNamed<{ initialTab?: never }>(() => import('../features/reports/ReportsPage'), 'ReportsPage');
const CreateInvoicePage = lazyNamed(() => import('../features/sales/CreateInvoicePage'), 'CreateInvoicePage');
const InvoiceDetailPage = lazyNamed(() => import('../features/sales/InvoiceDetailPage'), 'InvoiceDetailPage');
const InvoicesListPage = lazyNamed(() => import('../features/sales/InvoicesListPage'), 'InvoicesListPage');
const SalesDocPage = lazyNamed<{ mode: never }>(() => import('../features/sales/SalesDocPage'), 'SalesDocPage');
const SalesExtensionsPage = lazyNamed<{ section: never }>(
  () => import('../features/sales/SalesExtensionsPage'),
  'SalesExtensionsPage',
);
const CustomerPaymentsPage = lazyNamed(
  () => import('../features/sales/CustomerPaymentsPage'),
  'CustomerPaymentsPage',
);
const SupplierPayoutsPage = lazyNamed<{ initialMode?: never }>(
  () => import('../features/purchases/SupplierPayoutsPage'),
  'SupplierPayoutsPage',
);
const EwayDispatchPage = lazyNamed(
  () => import('../features/compliance/EwayDispatchPage'),
  'EwayDispatchPage',
);
const GstCompliancePage = lazyNamed(
  () => import('../features/compliance/GstCompliancePage'),
  'GstCompliancePage',
);
const PartyLedgersPage = lazyNamed(
  () => import('../features/books/BooksWorkspacePages'),
  'PartyLedgersPage',
);
const BankAccountsPage = lazyNamed(
  () => import('../features/books/BooksWorkspacePages'),
  'BankAccountsPage',
);
const AccountDirectoryPage = lazyNamed(
  () => import('../features/books/BooksWorkspacePages'),
  'AccountDirectoryPage',
);
const JournalVouchersPage = lazyNamed(
  () => import('../features/books/BooksWorkspacePages'),
  'JournalVouchersPage',
);
const PeriodLockPage = lazyNamed(
  () => import('../features/books/BooksWorkspacePages'),
  'PeriodLockPage',
);
const FinancialStatementsPage = lazyNamed(
  () => import('../features/reports/FinancialStatementsPage'),
  'FinancialStatementsPage',
);
const DocumentDesignerPage = lazyNamed(
  () => import('../features/settings/UtilitiesPages'),
  'DocumentDesignerPage',
);
const AuthorizedSignatoryPage = lazyNamed(
  () => import('../features/settings/UtilitiesPages'),
  'AuthorizedSignatoryPage',
);
const NumberingSeriesPage = lazyNamed(
  () => import('../features/settings/UtilitiesPages'),
  'NumberingSeriesPage',
);
const ModulePreferencesPage = lazyNamed(
  () => import('../features/settings/UtilitiesPages'),
  'ModulePreferencesPage',
);
const PaymentFollowupsPage = lazyNamed(
  () => import('../features/settings/UtilitiesPages'),
  'PaymentFollowupsPage',
);
const DataCleanupPage = lazyNamed(
  () => import('../features/settings/UtilitiesPages'),
  'DataCleanupPage',
);
const TrashRecoveryPage = lazyNamed(
  () => import('../features/settings/UtilitiesPages'),
  'TrashRecoveryPage',
);
const SuperAdminLayout = lazyNamed(
  () => import('../features/admin/SuperAdminLayout'),
  'SuperAdminLayout',
);
const SuperAdminPage = lazyNamed<{ section: never }>(
  () => import('../features/admin/SuperAdminPage'),
  'SuperAdminPage',
);
const PriceListsPage = lazyNamed(() => import('../features/sales/PriceListsPage'), 'PriceListsPage');
const QuotationsPage = lazyNamed(() => import('../features/sales/QuotationsPage'), 'QuotationsPage');
const SalesOrdersPage = lazyNamed(() => import('../features/sales/SalesOrdersPage'), 'SalesOrdersPage');
const SalesReturnsPage = lazyNamed(() => import('../features/sales/SalesReturnsPage'), 'SalesReturnsPage');
const ImportWizardPage = lazyNamed(() => import('../features/settings/ImportWizardPage'), 'ImportWizardPage');
const RolesPermissionsPage = lazyNamed(() => import('../features/settings/RolesPermissionsPage'), 'RolesPermissionsPage');
const SettingsPage = lazyNamed<{ activeTab?: never }>(() => import('../features/settings/SettingsPage'), 'SettingsPage');
const TeamStaffPage = lazyNamed(() => import('../features/settings/TeamStaffPage'), 'TeamStaffPage');
const SupplierDetailPage = lazyNamed(() => import('../features/suppliers/SupplierDetailPage'), 'SupplierDetailPage');
const SuppliersPage = lazyNamed(() => import('../features/suppliers/SuppliersPage'), 'SuppliersPage');

function PageLoader() {
  return (
    <div className="p-8 space-y-4">
      <div className="h-7 w-48 rounded-md bg-surface-subtle border border-line" />
      <div className="h-64 rounded-md bg-surface border border-line" />
    </div>
  );
}

export function AppRouter() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* Public Marketing Website */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/features" element={<FeaturesPage />} />
          <Route path="/industries" element={<IndustriesPage />} />
          <Route path="/why-ledgerflow" element={<WhyLedgerFlowPage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/partners" element={<PartnersPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
        </Route>

        {/* Authentication Routes */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/session-expired" element={<SessionExpiredPage />} />
        <Route
          path="/change-password"
          element={
            <ProtectedRoute allowWithoutOrg>
              <ChangeInitialPasswordPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/onboarding"
          element={
            <ProtectedRoute allowWithoutOrg>
              <OnboardingPage />
            </ProtectedRoute>
          }
        />

        {/* Public Shared Document View (Tokenized Read-Only Customer PDF/Print Link) */}
        <Route path="/share/:token" element={<SharedDocumentPage />} />

        {/* Dedicated Error Routes */}
        <Route path="/401" element={<UnauthorizedPage />} />
        <Route path="/403" element={<ForbiddenPage />} />
        <Route path="/404" element={<NotFoundPage />} />
        <Route path="/500" element={<ServerErrorPage />} />
        <Route path="/503" element={<ServiceUnavailablePage />} />
        <Route path="/maintenance" element={<MaintenancePage />} />
        <Route path="/offline" element={<OfflinePage />} />

        {/* Protected Platform Super Admin Console (Strict Bird's-Eye View) */}
        <Route
          path="admin"
          element={
            <ProtectedRoute requireSuperAdmin allowWithoutOrg>
              <SuperAdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<SuperAdminPage key="admin-overview" section={'overview' as never} />} />
          <Route path="profit-share" element={<SuperAdminPage key="admin-profit" section={'profit-share' as never} />} />
          <Route path="owners" element={<SuperAdminPage key="admin-owners" section={'owners' as never} />} />
          <Route path="activity" element={<SuperAdminPage key="admin-activity" section={'activity' as never} />} />
        </Route>

        {/* Protected Business Workspace */}
        <Route
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          <Route
            path="dashboard"
            element={
              <ProtectedRoute permission="dashboard:view">
                <DashboardPage />
              </ProtectedRoute>
            }
          />

          {/* Sales */}
          <Route
            path="sales/new"
            element={
              <ProtectedRoute permission="sales:create">
                <CreateInvoicePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/invoices"
            element={
              <ProtectedRoute permission="sales:view">
                <InvoicesListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/invoices/:id"
            element={
              <ProtectedRoute permission="sales:view">
                <InvoiceDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/quotations"
            element={
              <ProtectedRoute permission="quotations:manage">
                <QuotationsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/orders"
            element={
              <ProtectedRoute permission="sales_orders:manage">
                <SalesOrdersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/returns"
            element={
              <ProtectedRoute permission="sales_returns:manage">
                <SalesReturnsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/price-lists"
            element={
              <ProtectedRoute permission="customers:manage">
                <PriceListsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/pos"
            element={
              <ProtectedRoute permission="sales:create">
                <SalesDocPage key="pos" mode={'pos_bill' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/proforma"
            element={
              <ProtectedRoute permission="sales:view">
                <SalesDocPage key="proforma" mode={'proforma' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/challans"
            element={
              <ProtectedRoute permission="sales:view">
                <SalesDocPage key="challans" mode={'dispatch_challan' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/export"
            element={
              <ProtectedRoute permission="sales:view">
                <SalesDocPage key="export" mode={'export' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/adjustments"
            element={
              <ProtectedRoute permission="sales:view">
                <SalesDocPage key="adjustments" mode={'sales_adjustment' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/auto-billing"
            element={
              <ProtectedRoute permission="sales:create">
                <SalesExtensionsPage key="auto-billing" section={'auto-billing' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/job-work"
            element={
              <ProtectedRoute permission="sales:view">
                <SalesExtensionsPage key="job-work" section={'job-work' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/e-invoice"
            element={
              <ProtectedRoute permission="sales:view">
                <SalesExtensionsPage key="e-invoice" section={'e-invoice' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="sales/receipts-refunds"
            element={
              <ProtectedRoute permission="payments:manage">
                <CustomerPaymentsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="payments"
            element={
              <ProtectedRoute permission="payments:manage">
                <PaymentsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="finance/expenses"
            element={
              <ProtectedRoute permission="expenses:manage">
                <ExpensesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="finance/ageing"
            element={
              <ProtectedRoute permission="reports:view">
                <AgeingPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="approvals"
            element={
              <ProtectedRoute permission="approvals:manage">
                <ApprovalsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="notifications"
            element={
              <ProtectedRoute>
                <NotificationsPage />
              </ProtectedRoute>
            }
          />

          {/* Purchases */}
          <Route
            path="purchases"
            element={
              <ProtectedRoute permission="purchases:manage">
                <PurchasesListPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="purchases/orders"
            element={
              <ProtectedRoute permission="purchases:manage">
                <PurchaseOrdersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="purchases/receipts"
            element={
              <ProtectedRoute permission="purchases:manage">
                <GoodsReceiptsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="purchases/returns"
            element={
              <ProtectedRoute permission="purchase_returns:manage">
                <PurchaseReturnsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="purchases/new"
            element={
              <ProtectedRoute permission="purchases:manage">
                <PurchaseEntryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="purchases/payouts"
            element={
              <ProtectedRoute permission="payments:manage">
                <SupplierPayoutsPage key="sup-payouts" initialMode={'payouts' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="purchases/refunds"
            element={
              <ProtectedRoute permission="payments:manage">
                <SupplierPayoutsPage key="sup-refunds" initialMode={'refunds' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="purchases/:id"
            element={
              <ProtectedRoute permission="purchases:manage">
                <PurchaseDetailPage />
              </ProtectedRoute>
            }
          />

          {/* Inventory */}
          <Route
            path="inventory/products"
            element={
              <ProtectedRoute permission="products:view">
                <ProductsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="inventory/products/:id"
            element={
              <ProtectedRoute permission="products:view">
                <ProductDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="inventory/categories"
            element={
              <ProtectedRoute permission="products:view">
                <CategoriesUnitsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="inventory/warehouses"
            element={
              <ProtectedRoute permission="inventory:view">
                <WarehousesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="inventory/transfers"
            element={
              <ProtectedRoute permission="inventory:view">
                <TransfersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="inventory/batches"
            element={
              <ProtectedRoute permission="inventory:view">
                <BatchesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="inventory/stock-counts"
            element={
              <ProtectedRoute permission="inventory:view">
                <StockCountsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="inventory/stock"
            element={
              <ProtectedRoute permission="inventory:view">
                <StockOverviewPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="inventory/history"
            element={
              <ProtectedRoute permission="inventory:view">
                <StockHistoryPage />
              </ProtectedRoute>
            }
          />

          {/* Contacts */}
          <Route
            path="contacts/customers"
            element={
              <ProtectedRoute permission="customers:manage">
                <CustomersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="contacts/customers/:id"
            element={
              <ProtectedRoute permission="customers:manage">
                <CustomerDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="contacts/suppliers"
            element={
              <ProtectedRoute permission="suppliers:manage">
                <SuppliersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="contacts/suppliers/:id"
            element={
              <ProtectedRoute permission="suppliers:manage">
                <SupplierDetailPage />
              </ProtectedRoute>
            }
          />

          {/* Compliance & Dispatch + Books & Accounting */}
          <Route
            path="compliance/eway-dispatch"
            element={
              <ProtectedRoute permission="sales:view">
                <EwayDispatchPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="compliance/gst"
            element={
              <ProtectedRoute permission="reports:view">
                <GstCompliancePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="books/ledgers"
            element={
              <ProtectedRoute permission="reports:view">
                <PartyLedgersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="books/bank-accounts"
            element={
              <ProtectedRoute permission="payments:manage">
                <BankAccountsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="books/accounts"
            element={
              <ProtectedRoute permission="reports:view">
                <AccountDirectoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="books/journals"
            element={
              <ProtectedRoute permission="expenses:manage">
                <JournalVouchersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="books/period-lock"
            element={
              <ProtectedRoute permission="settings:manage">
                <PeriodLockPage />
              </ProtectedRoute>
            }
          />

          {/* Reports */}
          <Route
            path="reports"
            element={
              <ProtectedRoute permission="reports:view">
                <ReportsPage key="visual" initialTab={'visual' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="reports/financial-statements"
            element={
              <ProtectedRoute permission="reports:view">
                <FinancialStatementsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="reports/sales"
            element={
              <ProtectedRoute permission="reports:view">
                <ReportsPage key="sales" initialTab={'sales' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="reports/tax"
            element={
              <ProtectedRoute permission="reports:view">
                <ReportsPage key="tax-summary" initialTab={'tax-summary' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="reports/purchases"
            element={
              <ProtectedRoute permission="reports:view">
                <ReportsPage key="purchases" initialTab={'purchases' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="reports/stock"
            element={
              <ProtectedRoute permission="reports:view">
                <ReportsPage key="stock" initialTab={'stock' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="reports/payments"
            element={
              <ProtectedRoute permission="reports:view">
                <ReportsPage key="payments" initialTab={'payments' as never} />
              </ProtectedRoute>
            }
          />

          {/* Team */}
          <Route
            path="team/staff"
            element={
              <ProtectedRoute permission="staff:manage">
                <TeamStaffPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="team/roles"
            element={
              <ProtectedRoute permission="staff:manage">
                <RolesPermissionsPage />
              </ProtectedRoute>
            }
          />

          {/* Settings */}
          <Route
            path="settings/profile"
            element={
              <ProtectedRoute permission="settings:manage">
                <SettingsPage key="profile" activeTab={'profile' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/tax"
            element={
              <ProtectedRoute permission="settings:manage">
                <SettingsPage key="tax" activeTab={'tax' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/invoice"
            element={
              <ProtectedRoute permission="settings:manage">
                <SettingsPage key="invoice" activeTab={'invoice' as never} />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/import"
            element={
              <ProtectedRoute permission="settings:manage">
                <ImportWizardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/document-designer"
            element={
              <ProtectedRoute permission="settings:manage">
                <DocumentDesignerPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/signatory"
            element={
              <ProtectedRoute permission="settings:manage">
                <AuthorizedSignatoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/numbering"
            element={
              <ProtectedRoute permission="settings:manage">
                <NumberingSeriesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/modules"
            element={
              <ProtectedRoute permission="settings:manage">
                <ModulePreferencesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/followups"
            element={
              <ProtectedRoute permission="settings:manage">
                <PaymentFollowupsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/cleanup"
            element={
              <ProtectedRoute permission="settings:manage">
                <DataCleanupPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/trash"
            element={
              <ProtectedRoute permission="settings:manage">
                <TrashRecoveryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="settings/preferences"
            element={
              <ProtectedRoute permission="settings:manage">
                <SettingsPage key="preferences" activeTab={'preferences' as never} />
              </ProtectedRoute>
            }
          />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
