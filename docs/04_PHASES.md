# 04 — Development Phases & Scope Boundaries

## Phase 1 (Master Prompt 01 — Baseline Foundation — Complete)
- Multi-tenant SaaS foundation with `organization_id` isolation and PostgreSQL RLS.
- Auth provider abstraction (`SupabaseAuthProvider`), DB provider (`PostgresDatabaseProvider`), storage provider (`SupabaseStorageProvider` / `LocalStorageProvider`), notification provider (`NoopNotificationProvider`).
- Auth screens, business onboarding, staff roles & granular permissions, development mode auth (`AUTH_EMAIL_VERIFICATION_REQUIRED=false`).
- Products, categories, default & custom units, atomic stock ledger & adjustments.
- Customer & supplier management, basic purchases, GST invoicing, payments, dashboard, and baseline CSV reports.

## Phase 2 (Master Prompt 02 — Complete Business Operations & Theme Redesign — Current Release)
- **Inventory Automation & Multi-Location**: Warehouses CRUD & stock valuation, product variants (attributes + per-variant SKU/pricing), lot/batch & expiry tracking (`blockExpiredSales`), inter-warehouse transfers (`draft` -> `in_transit` -> `received` + cancel reversal), physical cycle-count audits with approval workflow, and weighted moving average cost (`avg_cost`) valuation.
- **Complete Sales & Purchase Lifecycle**: Quotations (`draft`/`sent`/`accepted`/duplicate/convert to SO or Invoice), Sales Orders with partial/full fulfilment to invoice, Sales Returns (saleable restock vs damaged exclusion) + Credit Notes & application, Customer Price Lists; Purchase Orders (`draft`/`pending_approval`/`approved`/`ordered`), Goods Receipt Notes (partial PO receipt, damaged qty exclusion, batch recording, auto/deferred purchase bill creation), Purchase Returns + Debit Notes & application.
- **Financial & Operational Controls**: Operating Expenses & categories, Receivables & Payables Ageing (Current, 1-30, 31-60, 61-90, 90+ buckets), Customer/Supplier Ledgers, Approval Queue workflow, deduped in-app Notification Center, CSV Data Import Wizard (`products`, `customers`, `suppliers`, `opening_stock`), and barcode generation/camera lookup.
- **Enterprise Light / Dark UI Redesign**: Semantic CSS custom property design system (`tokens.css`) supporting `Light`, `Dark`, and `System` modes persisted per user (`user_preferences.theme`), print-safe light invoices, redesigned topbar global search & alert bell, and analytics Dashboard + GST Tax Summary + P&L + Warehouse + Dead/Near-Expiry reports.

## Phase 3 (Master Prompt 03 — Planned Only, Out of Scope in Phase 2)
> [!NOTE]
> Phase 3 boundaries are preserved cleanly so current Phase 2 schemas remain forward-compatible without implementing Phase 3 portals prematurely.
- **Staff Identity & Employee Self-Service**: System-generated `EMP-XXX` Employee IDs, Employee-only scoped dashboard, shift/attendance & commission attribution hooks (`employee_id` future extension on memberships/invoices).
- **Platform Super Admin Console**: Platform-level organization directory, subscription/plan billing, feature flag management, impersonation audit, and cross-tenant telemetry console.
- **Ecosystem & Offline Sync**: Webhooks, external accounting connectors, desktop/mobile packaging, and offline POS synchronization.
