# 10 — Testing Strategy & Verified Scenarios

## 1. Test Stack
- **Backend Unit & PostgreSQL Integration**: Vitest + Supertest + `@electric-sql/pglite` (executes the exact SQL migrations from `database/migrations/` against real PostgreSQL engine semantics). Verified **6/6 test files, 32/32 tests passing** (`gst.test.ts` 7, `supabaseAuth.test.ts` 8, `employeeAuth.test.ts` 3, `demoAndPublic.test.ts` 3, `integration.test.ts` 5, `phase2.test.ts` 6).
- **Frontend Component & Routing Tests**: Vitest + React Testing Library + jsdom. Verified **1/1 test file, 11/11 tests passing** (`src/tests/app.test.tsx`).
- **Production TypeScript & Vite Builds**: Both `@ledgerflow/backend` (`tsc`) and `@ledgerflow/frontend` (`tsc --noEmit && vite build`) pass cleanly (`dist/assets/index-*.js` at **298.65 kB**, **87.89 kB gzip**).
- **Live E2E Verification**: Verified against running Vite (`:5173`) -> Express (`:5000`) -> Supabase Auth & live hosted Supabase PostgreSQL: live `/logo.svg`, `/public/config`, `/public/partner-inquiries`, Ravi Kumar (`ravi1123@gmail.com`) live login, `npm run db:seed:demo` / idempotency / `npm run db:clean:demo`, demo owner dashboard summary, and cashier RBAC cost/profit redaction + `403` reports block (`6/6` checks). Note: Interactive Chrome DevTools inspection could not attach (`DevToolsActivePort` not present on this machine).

## 2. Covered Scenarios
- **GST & Financial Math**: Intra-state CGST/SGST, inter-state IGST, tax-inclusive extraction, tax-exempt products, financial year labels, JPEG/PNG validation & EXIF stripping.
- **Auth & Onboarding**: 401 unauthenticated rejection, registration, invalid login rejection, `/auth/me` session restoration, multi-tenant onboarding.
- **Tenant Isolation**: Cross-org product/customer/invoice access blocked, `X-Organization-Id` header spoofing returns 403, deactivated staff immediately loses access, Cashier role blocked from admin/product-creation endpoints.
- **Phase 1 Inventory, Purchases & Billing**: Duplicate SKU blocked per org, negative stock guard, draft vs received purchases, draft vs finalized invoices, concurrent invoice numbering uniqueness, idempotent payments, invoice cancellation & stock reversal, live dashboard and reports synchronization.
- **Phase 2 Schema Parity & Operations (`phase2.test.ts`)**:
  - Verifies every column across `backend/src/database/schema.ts` matches `information_schema.columns` after running `0001..0004` migrations.
  - Per-user Light/Dark/System theme preferences, multi-warehouse CRUD & valuation, inter-warehouse transfers (`draft` -> `in_transit` -> `received` + cancel rollback).
  - Product variants, manual/GRN batches, expiry blocking during billing, and physical stock count creation -> submission -> approval variance posting.
  - Complete Quotation -> Sales Order -> partial/full Invoice -> Sales Return (`saleable` vs `damaged`) -> Credit Note application.
  - Complete Purchase Order -> partial GRN (weighted moving avg cost + damaged exclusion) -> Bill -> Purchase Return & Debit Note application.
  - Operating Expenses & categories, deduped Notifications refresh & mark-read, CSV Import preview & transactional commit, Receivables/Payables Ageing, and GST Tax Summary / Profit & Loss / Dead Stock / Near Expiry / Product Margin / Customer Sales / Warehouse Valuation reports.
- **Employee Password Management & First-Login Enforcement (`employeeAuth.test.ts`)**:
  - Sequential per-org `EMP-0001`, `EMP-0002` code generation, auto-generated & manual temporary password creation without storing plaintext passwords in Postgres or `audit_logs`, `403 PASSWORD_CHANGE_REQUIRED` enforcement across business APIs until `/auth/change-initial-password` completes, owner-only reset password enforcement (Cashier / cross-org owner blocked), and deactivation/reactivation login enforcement.
- **Frontend Foundation & Phase 2 UI (`app.test.tsx`)**: All 7 dedicated error routes (`/401`, `/403`, `/404`, `/500`, `/503`, `/maintenance`, `/offline`), inline login validation, password visibility toggle (`password` <-> `text`), protected route redirects, `DataTable`, `ThemeProvider` Light/Dark DOM class + `localStorage` persistence, and Phase 2 Reports/Import Wizard rendering.
