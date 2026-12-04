-- Migration: 0007_full_suite_erp.sql
-- Description: Additive ERP full-suite schema extensions with strict multi-tenant RLS
-- Covers:
--   1. Unified Sales Document Engine (doc_type, export fields, E-Invoice IRN/QR, parent_invoice_id, soft delete)
--   2. Soft delete (deleted_at) across documents/vouchers/payments for Trash & Recovery
--   3. Settings extensions (Period Lock, Document Designer, Authorized Signatory, Numbering & Series, Module Preferences)
--   4. Recurring Auto-Billing, Job Work Orders, TDS Entries, Bank Accounts & Reconciliations,
--      Account Directory (Chart of Accounts), Journal Vouchers, E-Way Dispatch, GSTR-2A/2B ITC Match,
--      and Payment Follow-up Rules

-- ============================================================================
-- 1. EXTEND SALES INVOICES (UNIFIED DOCUMENT ENGINE + E-INVOICE + EXPORT)
-- ============================================================================

ALTER TABLE sales_invoices
  ADD COLUMN IF NOT EXISTS doc_type VARCHAR(40) NOT NULL DEFAULT 'tax_invoice',
  ADD COLUMN IF NOT EXISTS currency_code VARCHAR(10) NOT NULL DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS exchange_rate NUMERIC(12, 4) NOT NULL DEFAULT 1.0000,
  ADD COLUMN IF NOT EXISTS lut_bond_number VARCHAR(100),
  ADD COLUMN IF NOT EXISTS port_code VARCHAR(40),
  ADD COLUMN IF NOT EXISTS shipping_bill_number VARCHAR(80),
  ADD COLUMN IF NOT EXISTS shipping_bill_date DATE,
  ADD COLUMN IF NOT EXISTS parent_invoice_id UUID REFERENCES sales_invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS converted_invoice_id UUID REFERENCES sales_invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS irn VARCHAR(120),
  ADD COLUMN IF NOT EXISTS ack_number VARCHAR(80),
  ADD COLUMN IF NOT EXISTS ack_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS signed_qr TEXT,
  ADD COLUMN IF NOT EXISTS e_invoice_status VARCHAR(30) NOT NULL DEFAULT 'not_applicable',
  ADD COLUMN IF NOT EXISTS bank_account_id UUID,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE sales_invoices DROP CONSTRAINT IF EXISTS chk_sales_invoices_doc_type;
ALTER TABLE sales_invoices
  ADD CONSTRAINT chk_sales_invoices_doc_type CHECK (
    doc_type IN (
      'tax_invoice',
      'pos_bill',
      'proforma',
      'dispatch_challan',
      'export_tax',
      'export_proforma',
      'sales_adjustment'
    )
  );

DO $$
DECLARE
  con_name TEXT;
BEGIN
  FOR con_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'sales_invoices'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%status%'
      AND pg_get_constraintdef(oid) NOT LIKE '%e_invoice_status%'
  LOOP
    EXECUTE format('ALTER TABLE sales_invoices DROP CONSTRAINT %I', con_name);
  END LOOP;
END $$;

ALTER TABLE sales_invoices
  ADD CONSTRAINT chk_sales_invoices_status CHECK (
    status IN ('draft', 'finalized', 'partially_paid', 'paid', 'cancelled', 'converted', 'dispatched')
  );

CREATE INDEX IF NOT EXISTS idx_sales_invoices_org_doctype_date
  ON sales_invoices (organization_id, doc_type, invoice_date DESC)
  WHERE deleted_at IS NULL;

-- ============================================================================
-- 2. SOFT-DELETE COLUMNS & PAYMENT METHOD ENHANCEMENT
-- ============================================================================

ALTER TABLE purchases ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS bank_account_id UUID;
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS bank_account_id UUID;

DO $$
DECLARE
  con_name TEXT;
BEGIN
  FOR con_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'payments'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%payment_method%'
  LOOP
    EXECUTE format('ALTER TABLE payments DROP CONSTRAINT %I', con_name);
  END LOOP;
END $$;

ALTER TABLE payments
  ADD CONSTRAINT chk_payments_payment_method CHECK (
    payment_method IN ('cash', 'upi', 'card', 'bank_transfer', 'cheque', 'other')
  );

-- ============================================================================
-- 3. SETTINGS & WORKSPACE UTILITIES EXTENSIONS
-- ============================================================================

ALTER TABLE organization_settings
  ADD COLUMN IF NOT EXISTS period_lock_date DATE,
  ADD COLUMN IF NOT EXISTS module_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE invoice_settings
  ADD COLUMN IF NOT EXISTS print_template VARCHAR(30) NOT NULL DEFAULT 'classic',
  ADD COLUMN IF NOT EXISTS paper_size VARCHAR(20) NOT NULL DEFAULT 'A4',
  ADD COLUMN IF NOT EXISTS visible_fields JSONB NOT NULL DEFAULT '{"hsn":true,"discount":true,"batch":true,"upiQr":true,"bankDetails":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS signature_image_url TEXT,
  ADD COLUMN IF NOT EXISTS stamp_image_url TEXT,
  ADD COLUMN IF NOT EXISTS series_config JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ============================================================================
-- 4. AUTO-BILLING RECURRING SCHEDULES
-- ============================================================================

CREATE TABLE IF NOT EXISTS recurring_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  schedule_name VARCHAR(160) NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  frequency VARCHAR(30) NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'quarterly', 'yearly')),
  start_date DATE NOT NULL,
  next_run_date DATE NOT NULL,
  end_date DATE,
  last_run_at TIMESTAMPTZ,
  auto_finalize BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed')),
  template_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  run_count INTEGER NOT NULL DEFAULT 0,
  deleted_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recurring_org_next
  ON recurring_schedules (organization_id, status, next_run_date)
  WHERE deleted_at IS NULL;

-- ============================================================================
-- 5. JOB WORK ORDERS
-- ============================================================================

CREATE TABLE IF NOT EXISTS job_work_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  job_number VARCHAR(80) NOT NULL,
  direction VARCHAR(20) NOT NULL DEFAULT 'outward' CHECK (direction IN ('outward', 'inward')),
  party_type VARCHAR(20) NOT NULL DEFAULT 'supplier' CHECK (party_type IN ('customer', 'supplier')),
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  party_name_snapshot VARCHAR(200) NOT NULL,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  challan_ref VARCHAR(80),
  issue_date DATE NOT NULL,
  expected_return_date DATE,
  completion_date DATE,
  process_type VARCHAR(120),
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_process', 'completed', 'cancelled')),
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_value NUMERIC(14, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  deleted_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, job_number)
);

-- ============================================================================
-- 6. TDS ENTRIES
-- ============================================================================

CREATE TABLE IF NOT EXISTS tds_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  entry_number VARCHAR(80) NOT NULL,
  direction VARCHAR(20) NOT NULL DEFAULT 'receivable' CHECK (direction IN ('receivable', 'payable')),
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  sales_invoice_id UUID REFERENCES sales_invoices(id) ON DELETE SET NULL,
  purchase_id UUID REFERENCES purchases(id) ON DELETE SET NULL,
  entry_date DATE NOT NULL,
  section_code VARCHAR(30) NOT NULL,
  rate_percent NUMERIC(6, 3) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
  base_amount NUMERIC(14, 2) NOT NULL CHECK (base_amount >= 0),
  tds_amount NUMERIC(14, 2) NOT NULL CHECK (tds_amount >= 0),
  certificate_number VARCHAR(100),
  notes TEXT,
  deleted_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, entry_number)
);

-- ============================================================================
-- 7. BANK ACCOUNTS & RECONCILIATIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS bank_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_name VARCHAR(150) NOT NULL,
  account_type VARCHAR(20) NOT NULL DEFAULT 'bank' CHECK (account_type IN ('bank', 'cash', 'upi')),
  bank_name VARCHAR(150),
  account_number VARCHAR(80),
  ifsc_code VARCHAR(30),
  branch VARCHAR(120),
  upi_id VARCHAR(120),
  opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bank_reconciliations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  bank_account_id UUID NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
  transaction_type VARCHAR(30) NOT NULL CHECK (transaction_type IN ('payment', 'expense', 'journal')),
  transaction_id UUID NOT NULL,
  statement_date DATE NOT NULL,
  reconciled_by UUID NOT NULL REFERENCES users(id),
  reconciled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT,
  UNIQUE(organization_id, transaction_type, transaction_id)
);

-- ============================================================================
-- 8. ACCOUNT DIRECTORY (CHART OF ACCOUNTS) & JOURNAL VOUCHERS
-- ============================================================================

CREATE TABLE IF NOT EXISTS accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(160) NOT NULL,
  account_group VARCHAR(30) NOT NULL CHECK (account_group IN ('assets', 'liabilities', 'income', 'expenses', 'equity')),
  sub_group VARCHAR(80),
  normal_balance VARCHAR(10) NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
  opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, code)
);

CREATE TABLE IF NOT EXISTS journal_vouchers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  voucher_number VARCHAR(80) NOT NULL,
  voucher_date DATE NOT NULL,
  narration TEXT NOT NULL,
  total_debit NUMERIC(14, 2) NOT NULL,
  total_credit NUMERIC(14, 2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'cancelled')),
  deleted_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(organization_id, voucher_number),
  CHECK (total_debit = total_credit)
);

CREATE TABLE IF NOT EXISTS journal_voucher_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  voucher_id UUID NOT NULL REFERENCES journal_vouchers(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id),
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  debit_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (debit_amount >= 0),
  credit_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),
  description TEXT
);

-- ============================================================================
-- 9. COMPLIANCE & DISPATCH (E-WAY BILLS & GSTR-2A/2B PORTAL RECORDS)
-- ============================================================================

CREATE TABLE IF NOT EXISTS eway_bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sales_invoice_id UUID NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
  eway_bill_number VARCHAR(80),
  transporter_name VARCHAR(160),
  transporter_id VARCHAR(40),
  vehicle_number VARCHAR(40),
  distance_km INTEGER NOT NULL DEFAULT 0,
  transport_mode VARCHAR(20) NOT NULL DEFAULT 'road' CHECK (transport_mode IN ('road', 'rail', 'air', 'ship')),
  supply_type VARCHAR(30) NOT NULL DEFAULT 'outward',
  valid_until DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'generated' CHECK (status IN ('draft', 'generated', 'cancelled')),
  nic_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS gst_portal_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  return_type VARCHAR(10) NOT NULL CHECK (return_type IN ('2A', '2B')),
  filing_period VARCHAR(10) NOT NULL,
  supplier_gstin VARCHAR(20) NOT NULL,
  supplier_name VARCHAR(200),
  invoice_number VARCHAR(80) NOT NULL,
  invoice_date DATE NOT NULL,
  taxable_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  cgst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  sgst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  igst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_tax NUMERIC(14, 2) NOT NULL DEFAULT 0,
  invoice_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  matched_purchase_id UUID REFERENCES purchases(id) ON DELETE SET NULL,
  match_status VARCHAR(30) NOT NULL DEFAULT 'missing_in_books',
  raw_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 10. PAYMENT FOLLOW-UPS
-- ============================================================================

CREATE TABLE IF NOT EXISTS payment_followup_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(140) NOT NULL,
  trigger_type VARCHAR(20) NOT NULL CHECK (trigger_type IN ('before_due', 'on_due', 'after_due')),
  days_offset INTEGER NOT NULL DEFAULT 0,
  channel VARCHAR(20) NOT NULL DEFAULT 'both' CHECK (channel IN ('email', 'whatsapp', 'both')),
  subject_template VARCHAR(250) NOT NULL,
  message_template TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 11. STRICT MULTI-TENANT RLS ON ALL NEW TABLES
-- ============================================================================

DO $$
DECLARE
  tbl TEXT;
  suite_tables TEXT[] := ARRAY[
    'recurring_schedules',
    'job_work_orders',
    'tds_entries',
    'bank_accounts',
    'bank_reconciliations',
    'accounts',
    'journal_vouchers',
    'journal_voucher_lines',
    'eway_bills',
    'gst_portal_records',
    'payment_followup_rules'
  ];
BEGIN
  FOREACH tbl IN ARRAY suite_tables LOOP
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
