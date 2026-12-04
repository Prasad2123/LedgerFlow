-- Migration: 0002_rls_and_indexes.sql
-- Description: Performance indexes, unique partial indexes, and PostgreSQL Row-Level Security (RLS) policies

-- ============================================================================
-- 1. PARTIAL UNIQUE & SEARCH INDEXES
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_products_org_sku_active
  ON products (organization_id, LOWER(sku))
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_org_name_active
  ON product_categories (organization_id, LOWER(name))
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_memberships_user_active
  ON organization_memberships (user_id, is_active);

CREATE INDEX IF NOT EXISTS idx_memberships_org_active
  ON organization_memberships (organization_id, is_active);

CREATE INDEX IF NOT EXISTS idx_products_org_status_name
  ON products (organization_id, status, name);

CREATE INDEX IF NOT EXISTS idx_products_org_barcode
  ON products (organization_id, barcode)
  WHERE barcode IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_stock_movements_org_product_created
  ON stock_movements (organization_id, product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customers_org_name
  ON customers (organization_id, status, name);

CREATE INDEX IF NOT EXISTS idx_suppliers_org_name
  ON suppliers (organization_id, status, name);

CREATE INDEX IF NOT EXISTS idx_purchases_org_date
  ON purchases (organization_id, purchase_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_purchases_org_supplier
  ON purchases (organization_id, supplier_id);

CREATE INDEX IF NOT EXISTS idx_sales_invoices_org_date
  ON sales_invoices (organization_id, invoice_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sales_invoices_org_customer
  ON sales_invoices (organization_id, customer_id);

CREATE INDEX IF NOT EXISTS idx_sales_invoices_org_status
  ON sales_invoices (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_payments_org_date
  ON payments (organization_id, payment_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created
  ON audit_logs (organization_id, created_at DESC);

-- ============================================================================
-- 2. ROW-LEVEL SECURITY (DEFENSE-IN-DEPTH TENANT ISOLATION)
-- ============================================================================
-- Strict tenant tables require `app.current_organization_id` to be set via
-- `SELECT set_config('app.current_organization_id', $1, true)` inside the
-- transaction. `organization_memberships` permits unset setting during login
-- membership discovery, and enforces matching org whenever set.

ALTER TABLE organization_memberships ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON organization_memberships;
CREATE POLICY tenant_isolation_policy ON organization_memberships
  USING (
    NULLIF(current_setting('app.current_organization_id', true), '') IS NULL
    OR organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_organization_id', true), '') IS NULL
    OR organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  );

DO $$
DECLARE
  tbl TEXT;
  strict_tenant_tables TEXT[] := ARRAY[
    'roles',
    'organization_settings',
    'invoice_settings',
    'product_categories',
    'units',
    'warehouses',
    'products',
    'stock_balances',
    'stock_movements',
    'customers',
    'suppliers',
    'purchases',
    'purchase_items',
    'purchase_payments',
    'invoice_number_sequences',
    'sales_invoices',
    'sales_invoice_items',
    'payments',
    'payment_allocations',
    'audit_logs',
    'idempotency_keys'
  ];
BEGIN
  FOREACH tbl IN ARRAY strict_tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I
       USING (
         organization_id = NULLIF(current_setting(''app.current_organization_id'', true), '''')::uuid
       )
       WITH CHECK (
         organization_id = NULLIF(current_setting(''app.current_organization_id'', true), '''')::uuid
       )',
      tbl
    );
  END LOOP;
END $$;
