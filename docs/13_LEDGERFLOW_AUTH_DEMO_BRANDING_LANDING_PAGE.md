# 13 — LedgerFlow Auth Recovery, Demo Data System, Branding & Public Website

## 1. Ravi Kumar Authentication Root Cause & Fix
- **Root Cause**: Database and Supabase Auth inspection for `ravi1123@gmail.com` confirmed that while `users` (`ac17cbfe-1d07-40e8-8e34-1178ec3d2658`), `organization_memberships` (`Hardware shop`, `stock_manager`, `EMP-0002`), `auth_identities` (`229662d7-9598-4f50-993e-b3f4403e8ef7`), and the Supabase Auth account existed, `password_updated_at` was `null` and no password had ever been provisioned on Supabase Auth when his account was originally created via invite-only flow. Consequently, password sign-in returned `Invalid login credentials`.
- **Fix Applied**: Retained his existing Supabase Auth user (`229662d7-9598-4f50-993e-b3f4403e8ef7`) and `Hardware shop` membership (`e127093a-1427-44ff-b809-63d5e9a29c37`) with zero duplicate records, provisioned a fresh cryptographic temporary password via Supabase Auth Admin API with `email_confirm: true` and `must_change_password = true`, and verified live Supabase sign-in (`signInWithPassword`) cleanly.
- **Auth Hardening**: Standardized `.trim().toLowerCase()` email normalization across schemas ([auth.routes.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/auth/auth.routes.ts)) and [supabaseAuthProvider.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/providers/auth/supabaseAuthProvider.ts), prevented inactive-membership employees from being routed to onboarding (`hasAnyMembership` check returning `403`), and added contextual user-friendly messages for network failure, backend unavailability, inactive accounts, and invalid credentials without revealing whether an email exists.

---

## 2. Employee Account Creation & Password Workflow
- Employees are created inside the owner's organization via `POST /api/v1/organizations/staff` ([organization.service.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/organizations/organization.service.ts)) with `passwordMode` (`auto` | `manual` | `invite`), sequential per-org employee IDs (`EMP-0001`, `EMP-0002`, ...), and orphan Supabase Auth cleanup (`deleteUserByProviderId`) if the Postgres transaction fails.
- Owner-only password reset (`POST /api/v1/organizations/staff/:membershipId/reset-password`) issues a one-time temporary password, sets `must_change_password = true`, and logs metadata without storing plaintext passwords.
- [resolveOrganization.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/middleware/resolveOrganization.ts) enforces `403 PASSWORD_CHANGE_REQUIRED` until `POST /api/v1/auth/change-initial-password` completes (and renews `HttpOnly` session cookies immediately).

---

## 3. Employee Identity Uniqueness
- One normalized email maps to one Supabase Auth identity (`auth_identities` unique constraints on `(provider, provider_user_id)` and `(user_id, provider)` plus unique `users.email`).
- In [organization.service.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/organizations/organization.service.ts), `inviteOrAddStaff` rejects both intra-org duplicates and cross-business employee email collisions with HTTP `409 Conflict` (`"This email already belongs to an employee or owner account in another business"`), preventing silent hijacking or cross-tenant data exposure. Explicitly approved multi-business owners retain support via `/api/v1/auth/onboarding/complete` while signed in.

---

## 4. Organization Membership & Shared Inventory Model
- Employees do not receive copied catalogs; every product, warehouse, customer, supplier, purchase, invoice, and payment belongs to `organizations.id` and executes inside `dbProvider.withTenant(...)`.
- Server-side RBAC redaction in [product.routes.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/products/product.routes.ts), [dashboard.routes.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/dashboard/dashboard.routes.ts), and [dashboard.service.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/dashboard/dashboard.service.ts) strips `purchasePrice`, `avgCost`, `grossProfit`, `estimatedOperatingProfit`, `rangeCogs`, `rangeExpenses`, `todayPurchases`, `rangePurchases`, and `outstandingPayables` from responses for roles lacking `purchases:manage` / `expenses:manage` / `reports:view` (verified live on Billing/Cashier accounts and echoed in [DashboardPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/dashboard/DashboardPage.tsx), [ProductsPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/products/ProductsPage.tsx), and [ProductDetailPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/products/ProductDetailPage.tsx)).

---

## 5. Demo Data Configuration
- Controlled by `DEMO_DATA_ENABLED` (`false` default in [.env.example](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/.env.example)) and local `DEMO_SEED_PASSWORD` in gitignored `.env` (never hardcoded in source).
- [env.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/config/env.ts) and [demoManager.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/database/demoManager.ts) reject startup/execution if `NODE_ENV=production` and `DEMO_DATA_ENABLED=true`.
- All demo records live exclusively under `organizations` rows flagged `is_demo = true` (`Hardware Shop Demo`, slug `hardware-shop-demo`).

---

## 6. Demo Seed & Cleanup Commands
- **Enable locally**: Set `DEMO_DATA_ENABLED=true` and `DEMO_SEED_PASSWORD=<dev-password>` in `.env`.
- **Seed idempotently**: `npm run db:seed:demo` (populates 4 demo accounts across Owner/Cashier/Stock/Accountant roles, 4 categories, 2 warehouses, 8 products — Laptop, Wireless Mouse, Keyboard, Monitor, HDMI Cable, USB Drive, Printer, Router — 3 customers, 2 suppliers, PO, GRN, purchase bills, sales quotation, sales order, 3 invoices, customer/supplier payments, sales/purchase returns, and 2 expenses using domain services).
- **Remove cleanly before production**: `npm run db:clean:demo` deletes all dependent demo tables in FK-safe dependency order strictly for `is_demo = true` organizations and removes demo-only users from PostgreSQL + Supabase Auth without touching real user data.
- **Disable before deployment**: Set `DEMO_DATA_ENABLED=false` (or omit it) in production environment variables.

---

## 7. Logo Asset Location
- Copied [backend/src/logo.svg](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/logo.svg) verbatim into [frontend/public/logo.svg](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/public/logo.svg) and created [Logo.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/components/ui/Logo.tsx).
- Applied via `/logo.svg` across favicon in [index.html](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/index.html), public header & footer in [PublicLayout.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/layouts/PublicLayout.tsx), [AuthLayout.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/layouts/AuthLayout.tsx) (Login/Register/Password screens), [AppLayout.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/layouts/AppLayout.tsx) (Owner & Employee sidebar), and [ProtectedRoute.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/app/ProtectedRoute.tsx) loading screen. Browser title standardized to `LedgerFlow`.

---

## 8. Theme Configuration (Light & Dark Only)
- Removed `'system'` theme mode across [index.html](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/index.html), [ThemeProvider.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/providers/ThemeProvider.tsx), [AppLayout.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/layouts/AppLayout.tsx), [SettingsPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/settings/SettingsPage.tsx), [organization.routes.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/organizations/organization.routes.ts), and [organization.service.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/organizations/organization.service.ts).

---

## 9. Shared Select Component
- Rebuilt [Select.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/components/ui/Select.tsx) as a custom ARIA `combobox`/`listbox` using `createPortal(..., document.body)`, Light/Dark tokens (`bg-surface` `#FFFFFF` / `#16212B`), Lucide `ChevronDown` & `Check`, inline search filtering, typeahead, `ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter`/`Escape` navigation, and synchronized hidden native `<select>` for seamless `react-hook-form` support.
- Upgraded all raw `<select>` controls across 12 frontend screens (`AppLayout`, `DashboardPage`, `ProductsPage`, `CustomersPage`, `SuppliersPage`, `StockHistoryPage`, `PaymentsPage`, `PurchaseEntryPage`, `PurchasesListPage`, `CreateInvoicePage`, `InvoicesListPage`, `SalesReturnsPage`, `TeamStaffPage`) to `<Select>`.

---

## 10. New Public Routes
- `/` — [HomePage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/pages/public/HomePage.tsx)
- `/features` — [FeaturesPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/pages/public/FeaturesPage.tsx)
- `/industries` — [IndustriesPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/pages/public/IndustriesPage.tsx)
- `/why-ledgerflow` — [WhyLedgerFlowPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/pages/public/WhyLedgerFlowPage.tsx)
- `/pricing` — [PricingPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/pages/public/PricingPage.tsx)
- `/partners` — [PartnersPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/pages/public/PartnersPage.tsx)

---

## 11. Landing Page Components
- [PublicLayout.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/layouts/PublicLayout.tsx) — Shared header (Features dropdown, Industries dropdown, Why LedgerFlow, Pricing, Partner With Us, Light/Dark toggle, Log In, Start Free Trial + mobile drawer), scroll-to-top + `#anchor` smooth scrolling, and shared deep-navy footer.
- [ProductPreview.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/components/public/ProductPreview.tsx) — Clean UI overview card matching implemented capabilities without fake data or gradients.

---

## 12. Contact & Pricing Configuration
- Managed server-side via [public.routes.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/public/public.routes.ts) (`GET /api/v1/public/config`, `POST /api/v1/public/partner-inquiries`):
  - Optional env keys `PUBLIC_CONTACT_EMAIL`, `PUBLIC_CONTACT_PHONE`, and `PUBLIC_CONTACT_LOCATION` populate the footer only when configured (omitted cleanly otherwise).
  - Pricing displays `custom_contact` ("Contact Us for Custom Business Pricing") alongside direct self-service trial registration because no subscription pricing tables exist yet.

---

## 13. Files Changed
- **Backend & DB**: `database/migrations/0006_demo_and_public_inquiries.sql`, `backend/src/config/env.ts`, `backend/src/app.ts`, `backend/src/database/schema.ts`, `backend/src/database/demoManager.ts`, `demoSeed.ts`, `demoClean.ts`, `backend/src/providers/auth/supabaseAuthProvider.ts`, `backend/src/modules/auth/auth.routes.ts`, `backend/src/modules/organizations/organization.service.ts`, `organization.routes.ts`, `backend/src/modules/products/product.routes.ts`, `backend/src/modules/dashboard/dashboard.routes.ts`, `dashboard.service.ts`, `backend/src/modules/public/public.routes.ts`, `backend/src/tests/employeeAuth.test.ts`, `phase2.test.ts`, `demoAndPublic.test.ts`, `package.json`, `backend/package.json`.
- **Frontend**: `frontend/public/logo.svg`, `frontend/index.html`, `frontend/src/components/ui/Logo.tsx`, `Select.tsx`, `frontend/src/components/public/ProductPreview.tsx`, `frontend/src/providers/ThemeProvider.tsx`, `frontend/src/layouts/AuthLayout.tsx`, `AppLayout.tsx`, `PublicLayout.tsx`, `frontend/src/app/AppRouter.tsx`, `ProtectedRoute.tsx`, `frontend/src/pages/auth/LoginPage.tsx`, `RegisterPage.tsx`, `frontend/src/pages/public/*`, `frontend/src/features/dashboard/DashboardPage.tsx`, `products/ProductsPage.tsx`, `products/ProductDetailPage.tsx`, `settings/SettingsPage.tsx`, `TeamStaffPage.tsx`, `customers/CustomersPage.tsx`, `suppliers/SuppliersPage.tsx`, `inventory/StockHistoryPage.tsx`, `payments/PaymentsPage.tsx`, `purchases/PurchaseEntryPage.tsx`, `PurchasesListPage.tsx`, `sales/CreateInvoicePage.tsx`, `InvoicesListPage.tsx`, `SalesReturnsPage.tsx`, `frontend/src/tests/app.test.tsx`.

---

## 14. Database Migrations
- Applied [0006_demo_and_public_inquiries.sql](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/database/migrations/0006_demo_and_public_inquiries.sql) (`organizations.is_demo`, `idx_organizations_is_demo`, `partner_inquiries`, `idx_partner_inquiries_email_created`) cleanly to live Supabase PostgreSQL and verified via Drizzle schema parity check.

---

## 15. Test Results
- **Backend TypeScript Build (`npm run build --prefix backend`)**: Passed (`tsc`, exit `0`).
- **Backend Vitest Suite (`npm test --prefix backend`)**: **6/6 files, 32/32 tests passed, 0 failed**.
- **Frontend TypeScript + Vite Build (`npm run build --prefix frontend`)**: Passed (`✓ built in 11.09s`, main entry `298.65 kB` / `87.89 kB` gzip, exit `0`).
- **Frontend Vitest Suite (`npm test --prefix frontend`)**: **1/1 file, 11/11 tests passed, 0 failed**.
- **Live Demo CLI Cycle (`db:seed:demo` -> `db:seed:demo` -> `db:clean:demo` -> `db:seed:demo`)**: Passed cleanly (`alreadySeeded` idempotent + `removedOrganizations: 1, removedDemoUsers: 4` cleanup + fresh demo dataset populated).
- **Live End-to-End Check (`:5173 -> :5000 -> Supabase Auth & PostgreSQL`)**: **6/6 checks passed**.

---

## 16. Remaining Known Issues
- Interactive Chrome DevTools inspection could not connect on this host (`DevToolsActivePort` missing), so live Chrome visual spot-checking across desktop/mobile viewports and native password autofill overlays should be done directly at `http://localhost:5173`.
- Ravi Kumar (`ravi1123@gmail.com`) was verified live with a fresh temporary password (`must_change_password = true`); on first login at `http://localhost:5173/login`, he will complete the forced `/change-password` step once.
