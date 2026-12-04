# 12 — Bug Fix, UI Polish & Performance Audit

## 1. Problems Identified
1. **Login & Registration Dark Autofill / Contrast Issues in Light Mode**: Browser autofill and OS dark-scheme hints caused email/password inputs on `/login` and `/register` to render dark fills in Light Mode, and password fields lacked visibility toggles.
2. **Broken Employee Authentication Provisioning & Repair (`Ravi Kumar`, `ravi1123@gmail.com`)**:
   - Creating staff via `POST /api/v1/organizations/staff` did not support owner-assigned or auto-generated initial passwords, returned no temporary password modal, and previously failed to persist the `auth_identities` link to Supabase Auth.
   - Live Supabase inspection confirmed `ravi1123@gmail.com` existed in `users` (`ac17cbfe-1d07-40e8-8e34-1178ec3d2658`) and `organization_memberships` (`Hardware shop` / `stock_manager`) and in Supabase Auth (`229662d7-9598-4f50-993e-b3f4403e8ef7`), but had no `auth_identities` row and unconfirmed email status, preventing password sign-in and owner reset.
   - Initial password change (`POST /api/v1/auth/change-initial-password`) invalidated old Supabase JWTs via `updateUserById` without issuing refreshed `HttpOnly` session cookies, producing `401` on subsequent API requests during live E2E testing.
3. **Dark-Grey Inputs in Light Mode on Billing & Purchase Screens**: Line-item inputs (`Quantity`, `Rate`, `Discount %`, `Tax %`, `Shipping Charges`, `Round Off`) in Sales Invoices and Purchases rendered dark backgrounds in Light Mode.
4. **Migration Runner Credential Brittle Failure**: `npm run migrate` failed with `28P01` / `ENOTFOUND` when `MIGRATION_DATABASE_URL` differed from a working `DATABASE_URL` in `.env`.
5. **Frontend Bundle Weight & Dashboard Query Overhead**: Main JS entry bundle measured **781.05 kB** minified without route splitting or vendor chunk isolation, and `DashboardService.getSummary` ran **10 sequential SQL round-trips**.

---

## 2. Root Causes
- **CSS Color-Scheme & Autofill Defaults**: [tokens.css](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/styles/tokens.css) lacked `color-scheme: light;` on `:root`; [index.css](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/styles/index.css) used `color-scheme: light dark` globally on form controls without `:-webkit-autofill` inset box-shadow overrides; line-item `<input>` elements in [CreateInvoicePage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/sales/CreateInvoicePage.tsx) and [PurchaseEntryPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/purchases/PurchaseEntryPage.tsx) omitted `bg-surface text-ink`.
- **Missing Staff Auth Link & Session Renewal**: Prior `inviteOrAddStaff` ignored the returned `AuthUserIdentity` (`providerUserId`), leaving `auth_identities` empty for invited/created staff. On `/auth/change-initial-password`, Supabase Admin `updateUserById(..., { password })` revoked existing JWTs, so omitting a fresh `signIn` cookie refresh caused immediate `401` errors on the next request.
- **Unconsolidated Dashboard Queries & Monolithic Route Graph**: `AppRouter.tsx` eagerly imported every page into the root chunk, and `DashboardService.getSummary` executed sequential awaits per KPI.

---

## 3. Files Changed
### Database & Backend
- [0005_employee_auth_and_indexes.sql](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/database/migrations/0005_employee_auth_and_indexes.sql)
- [migrate.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/database/migrate.ts)
- [schema.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/database/schema.ts)
- [sequences.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/utils/sequences.ts)
- [express.d.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/types/express.d.ts)
- [interfaces.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/providers/interfaces.ts)
- [supabaseAuthProvider.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/providers/auth/supabaseAuthProvider.ts)
- [authenticate.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/middleware/authenticate.ts)
- [resolveOrganization.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/middleware/resolveOrganization.ts)
- [auth.routes.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/auth/auth.routes.ts)
- [organization.service.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/organizations/organization.service.ts)
- [organization.routes.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/organizations/organization.routes.ts)
- [dashboard.service.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/dashboard/dashboard.service.ts)
- [testHelpers.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/tests/testHelpers.ts)
- [employeeAuth.test.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/tests/employeeAuth.test.ts)

### Frontend
- [tokens.css](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/styles/tokens.css)
- [index.css](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/styles/index.css)
- [vite.config.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/vite.config.ts)
- [api.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/types/api.ts)
- [Input.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/components/ui/Input.tsx), [Select.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/components/ui/Select.tsx), [Textarea.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/components/ui/Textarea.tsx)
- [AuthLayout.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/layouts/AuthLayout.tsx)
- [AppLayout.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/layouts/AppLayout.tsx)
- [AppRouter.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/app/AppRouter.tsx)
- [ProtectedRoute.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/app/ProtectedRoute.tsx)
- [LoginPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/pages/auth/LoginPage.tsx), [RegisterPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/pages/auth/RegisterPage.tsx), [ChangeInitialPasswordPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/pages/auth/ChangeInitialPasswordPage.tsx), [OnboardingPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/pages/auth/OnboardingPage.tsx)
- [TeamStaffPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/settings/TeamStaffPage.tsx), [RolesPermissionsPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/settings/RolesPermissionsPage.tsx)
- [CreateInvoicePage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/sales/CreateInvoicePage.tsx), [PurchaseEntryPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/purchases/PurchaseEntryPage.tsx)
- [app.test.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/tests/app.test.tsx)

---

## 4. UI Improvements
- Added Light/Dark `color-scheme` CSS token enforcement (`#FFFFFF` Light surface / `#16212B` Dark surface) and `:-webkit-autofill` inset shadows so autofilled credentials stay legible in both themes.
- Added accessible `Eye`/`EyeOff` password visibility toggles inside [Input.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/components/ui/Input.tsx) and `useId()` label bindings across `Input`, `Select`, and `Textarea`.
- Added Light/Dark theme switch directly inside [AuthLayout.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/layouts/AuthLayout.tsx) for pre-login usability.
- Fixed dark-grey numeric inputs and focus rings on [CreateInvoicePage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/sales/CreateInvoicePage.tsx) and [PurchaseEntryPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/purchases/PurchaseEntryPage.tsx).
- Replaced hardcoded `text-white` in brand-filled controls with `text-brand-on` across auth, onboarding, team, and role pages, and upgraded the notification badge contrast in [AppLayout.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/layouts/AppLayout.tsx).

---

## 5. Employee Password-Management Implementation
- **Sequential Employee Codes**: Migration `0005` + `getNextSequenceNumber(..., 'employee')` assign race-safe per-org IDs (`EMP-0001`, `EMP-0002`, ...) alongside `department`, `designation`, and `assigned_warehouse_id`. Backfilled `Ravi Kumar` (`ravi1123@gmail.com`) as `EMP-0002` and repaired his missing `auth_identities` link (`229662d7-9598-4f50-993e-b3f4403e8ef7`).
- **Owner Provisioning & Reset**: `POST /api/v1/organizations/staff` supports `passwordMode` (`auto` | `manual` | `invite`; omitted defaults to `'invite'` for legacy compatibility) using Supabase Admin `createUser` with immediate confirmation, plus rollback (`deleteUserByProviderId`) if the Postgres transaction fails. `POST /api/v1/organizations/staff/:membershipId/reset-password` enforces strict **Owner-role + same-org** authorization, repairs missing `auth_identities` links by email if needed, updates Supabase credentials, marks `must_change_password = true`, and returns a one-time temporary password in the response only.
- **Forced First-Login Rotation**: Non-`/api/v1/auth` backend routes return `403 PASSWORD_CHANGE_REQUIRED` while `mustChangePassword=true`, [ProtectedRoute.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/app/ProtectedRoute.tsx) redirects to `/change-password`, and `POST /api/v1/auth/change-initial-password` updates Supabase Auth + clears `must_change_password` + issues fresh `HttpOnly` session cookies.
- **Staff Management UI**: [TeamStaffPage.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/features/settings/TeamStaffPage.tsx) provides search/filter by name/email/EMP ID, Add Employee password modes, View/Edit Employee modals, owner-only Reset Password modal, and a one-time Credentials Copy modal.

---

## 6. Security Measures
- **Zero Plaintext Password Persistence**: Temporary/assigned passwords are passed straight to Supabase Admin Auth and never stored in Postgres tables or `audit_logs` metadata.
- **Strict Tenant & Owner Isolation**: Non-owners (e.g., Cashier with or without forged `X-Organization-Id`) and cross-tenant owners receive `403` on password reset.
- **Backend + Frontend First-Login Gate**: Protected routes cannot be bypassed with direct API calls while `mustChangePassword` is `true`.
- **Deactivation Enforcement**: Deactivating a membership blocks login/session resolution (`403` when accessing org routes).
- **Orphan Rollback**: If creating an employee fails in PostgreSQL after Supabase Admin user creation, `deleteUserByProviderId` cleans up the newly created Supabase Auth account.

---

## 7. Performance Improvements
- **Frontend Bundle Splitting ([vite.config.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/vite.config.ts) + [AppRouter.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/app/AppRouter.tsx))**: Converted heavy authenticated routes to `React.lazy` with `<Suspense>` and isolated `vendor-react`, `vendor-query`, `vendor-icons`, and `vendor-motion` chunks. Measured Vite build output reduced the main entry chunk from **781.05 kB** down to **279.30 kB (83.27 kB gzip)** with **0 chunk-size warnings**.
- **Search Debounce ([AppLayout.tsx](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/frontend/src/layouts/AppLayout.tsx))**: Added `250ms` debounce on global header search queries.
- **Dashboard SQL Consolidation ([dashboard.service.ts](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/backend/src/modules/dashboard/dashboard.service.ts))**: Consolidated `getSummary` from **10 sequential queries** down to **2 PostgreSQL queries**.
- **Composite & Partial Indexes ([0005_employee_auth_and_indexes.sql](file:///d:/INVENTORY%20MANAGEMENT%20APPLICATION/database/migrations/0005_employee_auth_and_indexes.sql))**: Added 6 targeted composite/partial indexes covering `sales_invoices`, `purchases`, `expenses`, `product_batches` expiry, and `approval_requests`.

---

## 8. Tests Performed
- **Backend Build (`npm run build --prefix backend`)**: Passed (`tsc`, exit code 0).
- **Backend Unit & PGlite Integration (`npm test --prefix backend`)**: **5/5 test files, 28/28 tests passed, 0 failed**:
  - `src/tests/gst.test.ts` (7 tests)
  - `src/tests/supabaseAuth.test.ts` (8 tests)
  - `src/tests/employeeAuth.test.ts` (2 tests)
  - `src/tests/integration.test.ts` (5 tests)
  - `src/tests/phase2.test.ts` (6 tests)
- **Frontend Build (`npm run build --prefix frontend`)**: Passed (`tsc --noEmit && vite build`, 1734 modules, main entry `279.30 kB` / `83.27 kB gzip`, exit code 0).
- **Frontend Component Tests (`npm test --prefix frontend`)**: **1/1 test file, 8/8 tests passed, 0 failed** (`src/tests/app.test.tsx`).
- **Live Migration (`npm run migrate`)**: Applied `0005_employee_auth_and_indexes.sql` cleanly to live Supabase PostgreSQL (`DATABASE_URL` fallback verified).
- **Live End-to-End Verification (`live-emp-e2e.mjs` via Vite `:5173` -> Express `:5000` -> Supabase Auth & PostgreSQL)**: Passed **8/8 live steps** (health check, owner onboarding, `EMP-0002` auto-password creation, live temp login with `mustChangePassword=true`, `403 PASSWORD_CHANGE_REQUIRED` enforcement, `/auth/change-initial-password` unlock + cookie renewal -> `200`, owner auto-reset + live Supabase relogin, consolidated `/dashboard/summary` `200`).

---

## 9. Remaining Known Issues
- **Interactive Chrome DevTools & Lighthouse Audit**: Chrome DevTools MCP could not attach on this host (`DevToolsActivePort` missing), so live Chrome rendered visual screenshots, real Core Web Vitals (LCP/CLS/INP), and Chrome Password Manager native autofill overlays should be visually spot-checked by opening `http://localhost:5173` in Chrome.
- **Ravi Kumar Temporary Password**: Ravi Kumar (`ravi1123@gmail.com`) was repaired (`EMP-0002` + `auth_identities` link verified) without overwriting his password silently; the `Hardware shop` owner should trigger **Reset Password** once from **Settings -> Team & Staff** to generate his first temporary password and share it securely.
