# 06 — Persistent Project Memory (For Future Agents)

## Stack & Entrypoints
- **Backend**: `backend/src/server.ts` -> `createApp` in `backend/src/app.ts`. Uses Express + Drizzle ORM (`backend/src/database/schema.ts`) + `decimal.js` + Zod.
- **Frontend**: `frontend/src/main.tsx` -> `AppRouter` in `frontend/src/app/AppRouter.tsx`, wrapped with `QueryClientProvider`, `ToastProvider`, `AuthProvider`, and `ThemeProvider`.
- **Migrations**:
  - `database/migrations/0001_initial_schema.sql` (Phase 1 core schema)
  - `database/migrations/0002_rls_and_indexes.sql` (RLS policies + performance indexes)
  - `database/migrations/0003_phase2_operations.sql` (Warehouses, variants, batches, transfers, stock counts, quotations, sales orders, returns/credit/debit notes, price lists, POs, GRNs, expenses, approvals, notifications, `user_preferences`, Phase 2 columns)
  - `database/migrations/0004_suppliers_terms.sql` (`credit_limit` & `payment_terms` on `suppliers`)
  - `database/migrations/0005_employee_auth_and_indexes.sql` (`users.must_change_password`, `users.password_updated_at`, `organization_memberships.employee_code` / `department` / `designation` / `assigned_warehouse_id` / `last_password_reset_at`, `organization_settings.employee_id_prefix`, sequential `EMP-0001` backfill, and composite dashboard/expiry performance indexes)
  - `database/migrations/0006_demo_and_public_inquiries.sql` (`organizations.is_demo` flag + `partner_inquiries` table)
  - `database/seeds/001_permissions.sql` (Phase 1 + Phase 2 granular permissions + default roles)
  - Executed via `npm run migrate`.

## Key Invariants
1. **Tenant Isolation**: Every tenant-owned query MUST run inside `dbProvider.withTenant(organizationId, ...)` AND include explicit `eq(table.organizationId, organizationId)` predicates.
2. **No Nested `withTenant` Deadlocks**: Because `PGlite` runs single-connection transactions, never call another `this.dbProvider.withTenant(...)` method from inside an already open `withTenant` callback; extract `*InTx(tx, ...)` helpers and pass `tx`.
3. **Stock Atomicity & Valuation**: Never mutate `stock_balances` directly outside `InventoryService.recordMovementInTx(tx, ...)`. Moving weighted average cost (`avg_cost`) updates on inward receipts, and `blockExpiredSales` prevents selling expired batches.
4. **Monetary Precision**: Always use `dec`, `round2`, `round4` from `backend/src/utils/money.ts` and `calculateGstLine` from `backend/src/utils/gst.ts`.
5. **Auth Tokens & Theme**: Auth tokens reside strictly in `HttpOnly` cookies (`lf_access_token`, `lf_refresh_token`, `lf_org_id`), never `localStorage`. Theme (`light`/`dark`/`system`) is stored per user in `user_preferences` and mirrored to `localStorage` for pre-paint anti-flash boot.
6. **Testing**: Backend tests use `@electric-sql/pglite` (real in-process PostgreSQL executing actual `.sql` migrations + schema parity verification against `information_schema.columns`) + Supertest.
