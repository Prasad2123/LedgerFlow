-- Migration: 0003_phase2_operations.sql
-- Description: Master Prompt 02 — Multi-warehouse, transfers, variants, batches, stock counts,
-- quotations, sales orders, returns/credit-debit notes, POs/GRNs, expenses, approvals,
-- notifications, user preferences, customer price lists, and GST/valuation enhancements.

-- ============================================================================
-- 1. EXTEND EXISTING TABLES
-- ============================================================================

ALTER TABLE warehouses
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS city VARCHAR(100),
  ADD COLUMN IF NOT EXISTS state VARCHAR(100),
  ADD COLUMN IF NOT EXISTS pin_code VARCHAR(20),
  ADD COLUMN IF NOT EXISTS contact_person VARCHAR(150),
  ADD COLUMN IF NOT EXISTS contact_number VARCHAR(30),
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS has_variants BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS track_batches BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS hsn_sac VARCHAR(30);

ALTER TABLE organization_settings
  ADD COLUMN IF NOT EXISTS block_expired_sales BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS discount_approval_threshold NUMERIC(7, 4) NOT NULL DEFAULT 25.0000,
  ADD COLUMN IF NOT EXISTS valuation_method VARCHAR(40) NOT NULL DEFAULT 'weighted_average';

ALTER TABLE invoice_settings
  ADD COLUMN IF NOT EXISTS footer_text TEXT,
  ADD COLUMN IF NOT EXISTS signature_label VARCHAR(120) DEFAULT 'Authorized Signatory',
  ADD COLUMN IF NOT EXISTS show_signature BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_terms VARCHAR(100) DEFAULT 'Due on Receipt';

-- ============================================================================
-- 2. USER PREFERENCES (THEME PERSISTENCE)
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
  theme VARCHAR(20) NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id)
);

-- ============================================================================
-- 3. PRODUCT VARIANTS & BATCHES
-- ============================================================================

CREATE TABLE IF NOT EXISTS product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name VARCHAR(200) NOT NULL,
  sku VARCHAR(100) NOT NULL,
  barcode VARCHAR(120),
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  purchase_price NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  selling_price NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  min_stock_level NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (min_stock_level >= 0),
  status VARCHAR(30) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_variants_org_sku_active
  ON product_variants (organization_id, LOWER(sku))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS product_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES product_variants(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  batch_number VARCHAR(100) NOT NULL,
  quantity_received NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
  quantity_available NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (quantity_available >= 0),
  cost_price NUMERIC(14, 4) NOT NULL DEFAULT 0,
  manufacturing_date DATE,
  expiry_date DATE,
  purchase_id UUID REFERENCES purchases(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_batches_org_prod_exp
  ON product_batches (organization_id, product_id, expiry_date);

-- Extend stock_balances for variant-level, in-transit, and moving weighted average cost
ALTER TABLE stock_balances
  ADD COLUMN IF NOT EXISTS variant_id UUID REFERENCES product_variants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS in_transit_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS avg_cost NUMERIC(14, 4) NOT NULL DEFAULT 0;

ALTER TABLE stock_balances DROP CONSTRAINT IF EXISTS stock_balances_organization_id_product_id_warehouse_id_key;
ALTER TABLE stock_balances DROP CONSTRAINT IF EXISTS uq_stock_balance_org_prod_wh;

CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_balance_org_prod_nullvar_wh
  ON stock_balances (organization_id, product_id, warehouse_id)
  WHERE variant_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_stock_balance_org_prod_var_wh
  ON stock_balances (organization_id, product_id, variant_id, warehouse_id)
  WHERE variant_id IS NOT NULL;

-- Backfill avg_cost from product purchase_price where 0
UPDATE stock_balances sb
SET avg_cost = p.purchase_price
FROM products p
WHERE sb.product_id = p.id AND sb.avg_cost = 0;

-- Extend stock_movements
ALTER TABLE stock_movements
  ADD COLUMN IF NOT EXISTS variant_id UUID REFERENCES product_variants(id),
  ADD COLUMN IF NOT EXISTS batch_id UUID REFERENCES product_batches(id),
  ADD COLUMN IF NOT EXISTS unit_cost_snapshot NUMERIC(14, 4);

DO $$
DECLARE
  con_name TEXT;
BEGIN
  FOR con_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'stock_movements'::regclass AND contype = 'c'
  LOOP
    EXECUTE format('ALTER TABLE stock_movements DROP CONSTRAINT %I', con_name);
  END LOOP;
END $$;

ALTER TABLE stock_movements
  ADD CONSTRAINT chk_stock_movements_type CHECK (
    movement_type IN (
      'opening_stock',
      'purchase_received',
      'sales_dispatched',
      'positive_adjustment',
      'negative_adjustment',
      'customer_return',
      'sale_cancelled',
      'transfer_out',
      'transfer_in',
      'transfer_cancelled',
      'sales_return',
      'purchase_return',
      'stock_count_adjustment'
    )
  );

-- ============================================================================
-- 4. WAREHOUSE TRANSFERS & STOCK COUNTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  transfer_number VARCHAR(80) NOT NULL,
  source_warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  destination_warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  status VARCHAR(30) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'dispatched', 'in_transit', 'received', 'cancelled')),
  notes TEXT,
  dispatched_at TIMESTAMPTZ,
  dispatched_by UUID REFERENCES users(id),
  received_at TIMESTAMPTZ,
  received_by UUID REFERENCES users(id),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, transfer_number),
  CHECK (source_warehouse_id <> destination_warehouse_id)
);

CREATE TABLE IF NOT EXISTS stock_transfer_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  transfer_id UUID NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  variant_id UUID REFERENCES product_variants(id),
  quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
  received_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS stock_counts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  count_number VARCHAR(80) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  status VARCHAR(30) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'approved', 'applied', 'rejected')),
  notes TEXT,
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES users(id),
  applied_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, count_number)
);

CREATE TABLE IF NOT EXISTS stock_count_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  stock_count_id UUID NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  variant_id UUID REFERENCES product_variants(id),
  expected_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0,
  physical_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0,
  variance_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0,
  remarks TEXT
);

-- ============================================================================
-- 5. QUOTATIONS, SALES ORDERS, ENHANCED INVOICES & SALES RETURNS
-- ============================================================================

CREATE TABLE IF NOT EXISTS quotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id),
  quotation_number VARCHAR(80) NOT NULL,
  quotation_date DATE NOT NULL,
  expiry_date DATE,
  customer_name_snapshot VARCHAR(200) NOT NULL,
  place_of_supply VARCHAR(100),
  is_inter_state BOOLEAN NOT NULL DEFAULT FALSE,
  gst_applicable BOOLEAN NOT NULL DEFAULT FALSE,
  tax_inclusive BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(30) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'sent', 'accepted', 'rejected', 'expired', 'converted')),
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  terms_and_conditions TEXT,
  converted_invoice_id UUID REFERENCES sales_invoices(id),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, quotation_number)
);

CREATE TABLE IF NOT EXISTS quotation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  quotation_id UUID NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  variant_id UUID REFERENCES product_variants(id),
  product_name_snapshot VARCHAR(250) NOT NULL,
  sku_snapshot VARCHAR(100) NOT NULL,
  unit_name_snapshot VARCHAR(40) NOT NULL,
  hsn_sac_snapshot VARCHAR(30),
  quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(14, 4) NOT NULL CHECK (unit_price >= 0),
  discount_percent NUMERIC(7, 4) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_rate NUMERIC(7, 4) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  line_total NUMERIC(14, 2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sales_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id),
  quotation_id UUID REFERENCES quotations(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  order_number VARCHAR(80) NOT NULL,
  order_date DATE NOT NULL,
  expected_delivery_date DATE,
  customer_name_snapshot VARCHAR(200) NOT NULL,
  place_of_supply VARCHAR(100),
  status VARCHAR(30) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'confirmed', 'partially_fulfilled', 'fulfilled', 'cancelled')),
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, order_number)
);

CREATE TABLE IF NOT EXISTS sales_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sales_order_id UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  variant_id UUID REFERENCES product_variants(id),
  product_name_snapshot VARCHAR(250) NOT NULL,
  sku_snapshot VARCHAR(100) NOT NULL,
  unit_name_snapshot VARCHAR(40) NOT NULL,
  quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
  fulfilled_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0,
  unit_price NUMERIC(14, 4) NOT NULL CHECK (unit_price >= 0),
  discount_percent NUMERIC(7, 4) NOT NULL DEFAULT 0,
  tax_rate NUMERIC(7, 4) NOT NULL DEFAULT 0,
  line_total NUMERIC(14, 2) NOT NULL DEFAULT 0
);

ALTER TABLE sales_invoices
  ADD COLUMN IF NOT EXISTS quotation_id UUID REFERENCES quotations(id),
  ADD COLUMN IF NOT EXISTS sales_order_id UUID REFERENCES sales_orders(id),
  ADD COLUMN IF NOT EXISTS customer_po_number VARCHAR(100),
  ADD COLUMN IF NOT EXISTS payment_terms VARCHAR(100),
  ADD COLUMN IF NOT EXISTS shipping_charges NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS packaging_charges NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS additional_charges NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS terms_and_conditions TEXT,
  ADD COLUMN IF NOT EXISTS internal_remarks TEXT;

ALTER TABLE sales_invoice_items
  ADD COLUMN IF NOT EXISTS variant_id UUID REFERENCES product_variants(id),
  ADD COLUMN IF NOT EXISTS batch_id UUID REFERENCES product_batches(id),
  ADD COLUMN IF NOT EXISTS hsn_sac_snapshot VARCHAR(30);

CREATE TABLE IF NOT EXISTS sales_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sales_invoice_id UUID NOT NULL REFERENCES sales_invoices(id),
  customer_id UUID REFERENCES customers(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  return_number VARCHAR(80) NOT NULL,
  return_date DATE NOT NULL,
  reason TEXT NOT NULL,
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  cgst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  sgst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  igst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'cancelled')),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, return_number)
);

CREATE TABLE IF NOT EXISTS sales_return_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sales_return_id UUID NOT NULL REFERENCES sales_returns(id) ON DELETE CASCADE,
  invoice_item_id UUID NOT NULL REFERENCES sales_invoice_items(id),
  product_id UUID NOT NULL REFERENCES products(id),
  variant_id UUID REFERENCES product_variants(id),
  quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
  condition VARCHAR(20) NOT NULL DEFAULT 'saleable' CHECK (condition IN ('saleable', 'damaged')),
  unit_price NUMERIC(14, 4) NOT NULL,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  line_total NUMERIC(14, 2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sales_return_id UUID NOT NULL REFERENCES sales_returns(id),
  sales_invoice_id UUID NOT NULL REFERENCES sales_invoices(id),
  customer_id UUID REFERENCES customers(id),
  credit_note_number VARCHAR(80) NOT NULL,
  issue_date DATE NOT NULL,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  applied_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  remaining_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'partially_applied', 'applied', 'void')),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, credit_note_number)
);

-- ============================================================================
-- 6. PURCHASE ORDERS, GOODS RECEIPTS & PURCHASE RETURNS / DEBIT NOTES
-- ============================================================================

CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  po_number VARCHAR(80) NOT NULL,
  order_date DATE NOT NULL,
  expected_date DATE,
  supplier_name_snapshot VARCHAR(200) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'ordered', 'partially_received', 'received', 'cancelled')),
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, po_number)
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  variant_id UUID REFERENCES product_variants(id),
  product_name_snapshot VARCHAR(250) NOT NULL,
  sku_snapshot VARCHAR(100) NOT NULL,
  unit_name_snapshot VARCHAR(40) NOT NULL,
  ordered_quantity NUMERIC(14, 4) NOT NULL CHECK (ordered_quantity > 0),
  received_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0,
  unit_cost NUMERIC(14, 4) NOT NULL CHECK (unit_cost >= 0),
  discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_rate NUMERIC(7, 4) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  line_total NUMERIC(14, 2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS goods_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  purchase_order_id UUID REFERENCES purchase_orders(id),
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  grn_number VARCHAR(80) NOT NULL,
  receipt_date DATE NOT NULL,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, grn_number)
);

CREATE TABLE IF NOT EXISTS goods_receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  goods_receipt_id UUID NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
  purchase_order_item_id UUID REFERENCES purchase_order_items(id),
  product_id UUID NOT NULL REFERENCES products(id),
  variant_id UUID REFERENCES product_variants(id),
  received_quantity NUMERIC(14, 4) NOT NULL CHECK (received_quantity >= 0),
  damaged_quantity NUMERIC(14, 4) NOT NULL DEFAULT 0 CHECK (damaged_quantity >= 0),
  unit_cost NUMERIC(14, 4) NOT NULL,
  batch_number VARCHAR(100),
  expiry_date DATE
);

ALTER TABLE purchases
  ADD COLUMN IF NOT EXISTS purchase_order_id UUID REFERENCES purchase_orders(id),
  ADD COLUMN IF NOT EXISTS goods_receipt_id UUID REFERENCES goods_receipts(id),
  ADD COLUMN IF NOT EXISTS supplier_invoice_date DATE,
  ADD COLUMN IF NOT EXISTS shipping_charges NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS additional_charges NUMERIC(14, 2) NOT NULL DEFAULT 0;

ALTER TABLE purchase_items
  ADD COLUMN IF NOT EXISTS variant_id UUID REFERENCES product_variants(id),
  ADD COLUMN IF NOT EXISTS batch_id UUID REFERENCES product_batches(id),
  ADD COLUMN IF NOT EXISTS hsn_sac_snapshot VARCHAR(30);

CREATE TABLE IF NOT EXISTS purchase_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  purchase_id UUID NOT NULL REFERENCES purchases(id),
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id),
  return_number VARCHAR(80) NOT NULL,
  return_date DATE NOT NULL,
  reason TEXT NOT NULL,
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'cancelled')),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, return_number)
);

CREATE TABLE IF NOT EXISTS purchase_return_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  purchase_return_id UUID NOT NULL REFERENCES purchase_returns(id) ON DELETE CASCADE,
  purchase_item_id UUID NOT NULL REFERENCES purchase_items(id),
  product_id UUID NOT NULL REFERENCES products(id),
  variant_id UUID REFERENCES product_variants(id),
  quantity NUMERIC(14, 4) NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(14, 4) NOT NULL,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  line_total NUMERIC(14, 2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS debit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  purchase_return_id UUID NOT NULL REFERENCES purchase_returns(id),
  purchase_id UUID NOT NULL REFERENCES purchases(id),
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  debit_note_number VARCHAR(80) NOT NULL,
  issue_date DATE NOT NULL,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  applied_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  remaining_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'partially_applied', 'applied', 'void')),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, debit_note_number)
);

-- ============================================================================
-- 7. EXPENSES, CUSTOMER PRICE LISTS, APPROVALS & NOTIFICATIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, name)
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES expense_categories(id),
  expense_number VARCHAR(80) NOT NULL,
  expense_date DATE NOT NULL,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(40) NOT NULL CHECK (payment_method IN ('cash', 'upi', 'card', 'bank_transfer', 'other')),
  vendor_payee VARCHAR(200),
  description TEXT,
  reference_number VARCHAR(120),
  receipt_url VARCHAR(500),
  status VARCHAR(30) NOT NULL DEFAULT 'paid'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'paid', 'cancelled')),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, expense_number)
);

CREATE TABLE IF NOT EXISTS customer_price_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customer_price_list_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  price_list_id UUID NOT NULL REFERENCES customer_price_lists(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES product_variants(id) ON DELETE CASCADE,
  min_quantity NUMERIC(14, 4) NOT NULL DEFAULT 1,
  custom_price NUMERIC(14, 4),
  discount_percent NUMERIC(7, 4) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entity_type VARCHAR(60) NOT NULL,
  entity_id UUID NOT NULL,
  reference_number VARCHAR(80),
  requested_action VARCHAR(100) NOT NULL,
  requested_by UUID NOT NULL REFERENCES users(id),
  approver_id UUID REFERENCES users(id),
  status VARCHAR(30) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reason TEXT,
  decision_notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(60) NOT NULL,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  entity_type VARCHAR(60),
  entity_id UUID,
  dedupe_key VARCHAR(160),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_org_dedupe_unread
  ON notifications (organization_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL AND is_read = FALSE;

CREATE INDEX IF NOT EXISTS idx_notifications_org_created
  ON notifications (organization_id, is_read, created_at DESC);

-- ============================================================================
-- 8. ROW-LEVEL SECURITY ON ALL NEW TENANT TABLES
-- ============================================================================

DO $$
DECLARE
  tbl TEXT;
  new_tenant_tables TEXT[] := ARRAY[
    'product_variants',
    'product_batches',
    'stock_transfers',
    'stock_transfer_items',
    'stock_counts',
    'stock_count_items',
    'quotations',
    'quotation_items',
    'sales_orders',
    'sales_order_items',
    'sales_returns',
    'sales_return_items',
    'credit_notes',
    'purchase_orders',
    'purchase_order_items',
    'goods_receipts',
    'goods_receipt_items',
    'purchase_returns',
    'purchase_return_items',
    'debit_notes',
    'expense_categories',
    'expenses',
    'customer_price_lists',
    'customer_price_list_items',
    'approval_requests',
    'notifications'
  ];
BEGIN
  FOREACH tbl IN ARRAY new_tenant_tables LOOP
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
