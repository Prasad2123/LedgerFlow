# 02 — System Architecture

## 1. Layered Architecture

LedgerFlow enforces strict separation of concerns across six layers:

1. **Presentation Layer (`frontend/src/`)**: React 19 + TypeScript + Vite + Tailwind CSS + TanStack Query + React Hook Form + Zod. All API calls pass through `src/services/apiClient.ts`. No business or tax truth resides solely on the client.
2. **API / Route Layer (`backend/src/modules/*/*.routes.ts`)**: Express routers validate payloads with Zod (`validateBody` -> HTTP 422), enforce authentication (`authenticate`), tenant resolution (`resolveOrganization`), and RBAC (`requirePermission`), and delegate to services.
3. **Business / Service Layer (`backend/src/modules/*/*.service.ts`)**: Implements decimal monetary math (`decimal.js`), GST rules, atomic inventory/invoice/payment orchestration, idempotency, and audit logging.
4. **Data-Access / ORM Layer (`backend/src/database/schema.ts`)**: Drizzle ORM typed PostgreSQL queries executed within `DatabaseProvider.withTenant(organizationId, ...)` transactions.
5. **Database Layer (`database/migrations/*.sql`)**: Standard PostgreSQL 13+ tables, constraints, indexes, and Row-Level Security (RLS) policies.
6. **External Provider Layer (`backend/src/providers/`)**:
   - `AuthProvider` -> `SupabaseAuthProvider`
   - `DatabaseProvider` -> `PostgresDatabaseProvider`
   - `FileStorageProvider` -> `SupabaseStorageProvider` / `LocalStorageProvider`
   - `NotificationProvider` -> `NoopNotificationProvider`

## 2. Security & Session Architecture

- Authentication tokens are stored in `HttpOnly`, `SameSite=Lax` cookies (`lf_access_token`, `lf_refresh_token`, `lf_org_id`) rather than `localStorage` or `sessionStorage`.
- `resolveOrganization` never trusts an arbitrary client `X-Organization-Id` header without verifying an active row in `organization_memberships` for the authenticated user.
- Every tenant-scoped database transaction calls `SELECT set_config('app.current_organization_id', $1, true)` so PostgreSQL RLS policies act as defense-in-depth alongside explicit `organization_id` filters.

## 3. PostgreSQL Portability

- Uses standard PostgreSQL types (`UUID`, `TIMESTAMPTZ`, `NUMERIC(14,4)`, `NUMERIC(14,2)`, `JSONB`, `DATE`) and built-in `gen_random_uuid()`.
- Zero Supabase-specific extensions or database triggers holding business logic.
- Switching from Supabase PostgreSQL to RDS, Cloud SQL, or self-hosted PostgreSQL requires only updating `DATABASE_URL` and swapping `AuthProvider`/`FileStorageProvider` adapters if desired.
