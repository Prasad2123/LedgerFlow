# 07 — Database Architecture & ER Diagram

## 1. Entity-Relationship Overview

```mermaid
erDiagram
  users ||--o{ auth_identities : has
  users ||--o{ organization_memberships : joins
  users ||--o{ user_preferences : configures
  organizations ||--o{ organization_memberships : has
  organizations ||--|| organization_settings : configures
  organizations ||--|| invoice_settings : configures
  organizations ||--o{ roles : defines
  roles ||--o{ role_permissions : grants
  permissions ||--o{ role_permissions : mapped_to
  organization_memberships ||--o{ membership_roles : assigned
  roles ||--o{ membership_roles : assigned

  organizations ||--o{ product_categories : owns
  organizations ||--o{ units : owns
  organizations ||--o{ warehouses : owns
  organizations ||--o{ products : owns
  products ||--o{ product_variants : defines
  products ||--o{ product_batches : tracks_lots
  warehouses ||--o{ product_batches : stores
  products ||--o{ stock_balances : tracks
  warehouses ||--o{ stock_balances : stores
  products ||--o{ stock_movements : ledger
  warehouses ||--o{ stock_movements : ledger
  organizations ||--o{ stock_transfers : moves
  stock_transfers ||--o{ stock_transfer_items : contains
  organizations ||--o{ stock_counts : audits
  stock_counts ||--o{ stock_count_items : measures

  organizations ||--o{ customers : owns
  customers ||--o{ customer_price_lists : assigned
  customer_price_lists ||--o{ customer_price_list_items : rules
  organizations ||--o{ suppliers : owns
  organizations ||--o{ purchase_orders : issues
  purchase_orders ||--o{ purchase_order_items : contains
  organizations ||--o{ goods_receipts : receives
  goods_receipts ||--o{ goods_receipt_items : contains
  suppliers ||--o{ purchases : supplies
  purchases ||--o{ purchase_items : contains
  purchases ||--o{ purchase_returns : returned_via
  purchase_returns ||--o{ debit_notes : issues

  customers ||--o{ quotations : receives
  quotations ||--o{ quotation_items : contains
  customers ||--o{ sales_orders : orders
  sales_orders ||--o{ sales_order_items : contains
  customers ||--o{ sales_invoices : billed_to
  sales_invoices ||--o{ sales_invoice_items : contains
  sales_invoices ||--o{ sales_returns : returned_via
  sales_returns ||--o{ credit_notes : issues
  organizations ||--o{ invoice_number_sequences : sequences

  organizations ||--o{ expense_categories : classifies
  expense_categories ||--o{ expenses : tracks
  organizations ||--o{ payments : records
  payments ||--o{ payment_allocations : allocates
  organizations ||--o{ approval_requests : governs
  organizations ||--o{ notifications : alerts
  organizations ||--o{ audit_logs : audits
  organizations ||--o{ idempotency_keys : deduplicates
```

## 2. Migration & Backup Strategy

- All schema changes live in `database/migrations/` as sequential `.sql` files tracked in `schema_migrations`:
  - `0001_initial_schema.sql` — Phase 1 baseline tables
  - `0002_rls_and_indexes.sql` — Multi-tenant RLS policies & indexes
  - `0003_phase2_operations.sql` — Phase 2 operational tables, columns, RLS policies, and indexes
  - `0004_suppliers_terms.sql` — Supplier `credit_limit` & `payment_terms`
  - `0005_employee_auth_and_indexes.sql` — Employee ID (`EMP-0001`), first-login password enforcement (`must_change_password`), warehouse/department staff metadata, and dashboard/expiry composite indexes
  - `0006_demo_and_public_inquiries.sql` — Removable `organizations.is_demo` flag and `partner_inquiries` table for the public website
- Run migrations & seeds: `npm run migrate` (uses `MIGRATION_DATABASE_URL` if set, otherwise falls back to `DATABASE_URL`).
- Both runtime and migration CLI share [`parsePgConnection`](file:///d:/INVENTORY%20 MANAGEMENT%20APPLICATION/backend/src/database/pgConfig.ts) for safe URI parsing and TLS configuration (`{ rejectUnauthorized: false }` for hosted Supabase poolers).
- **Drizzle Schema Parity Guard**: Automated integration tests in `backend/src/tests/phase2.test.ts` verify that every column defined in `backend/src/database/schema.ts` exists in the migrated PostgreSQL `information_schema.columns`.
- Backup procedure: Use `pg_dump --format=custom --no-owner --dbname="$DATABASE_URL" -f backup.dump` and restore with `pg_restore`.
