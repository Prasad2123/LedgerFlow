-- Migration: 0005_employee_auth_and_indexes.sql
-- Description: Employee IDs, branch/warehouse scoping metadata, temporary password enforcement, and performance indexes

-- 1. User password-change enforcement columns
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS password_updated_at TIMESTAMPTZ;

-- 2. Organization membership employee metadata
ALTER TABLE organization_memberships
  ADD COLUMN IF NOT EXISTS employee_code VARCHAR(40),
  ADD COLUMN IF NOT EXISTS department VARCHAR(120),
  ADD COLUMN IF NOT EXISTS designation VARCHAR(120),
  ADD COLUMN IF NOT EXISTS assigned_warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_password_reset_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_org_employee_code
  ON organization_memberships (organization_id, UPPER(employee_code))
  WHERE employee_code IS NOT NULL;

-- 3. Configurable Employee ID prefix per organization
ALTER TABLE organization_settings
  ADD COLUMN IF NOT EXISTS employee_id_prefix VARCHAR(20) NOT NULL DEFAULT 'EMP';

-- 4. Backfill employee_code sequentially per organization for existing memberships
WITH numbered AS (
  SELECT
    id,
    organization_id,
    ROW_NUMBER() OVER (PARTITION BY organization_id ORDER BY created_at ASC, id ASC) AS rn
  FROM organization_memberships
  WHERE employee_code IS NULL
),
existing_max AS (
  SELECT
    organization_id,
    COALESCE(
      MAX(
        CASE
          WHEN employee_code ~ '-[0-9]+$' THEN SUBSTRING(employee_code FROM '([0-9]+)$')::INT
          ELSE 0
        END
      ),
      0
    ) AS max_num
  FROM organization_memberships
  GROUP BY organization_id
)
UPDATE organization_memberships om
SET employee_code = COALESCE(os.employee_id_prefix, 'EMP') || '-' || LPAD((COALESCE(em.max_num, 0) + n.rn)::TEXT, 4, '0')
FROM numbered n
LEFT JOIN existing_max em ON em.organization_id = n.organization_id
LEFT JOIN organization_settings os ON os.organization_id = n.organization_id
WHERE om.id = n.id;

-- Sync sequence table for future employee IDs
INSERT INTO invoice_number_sequences (organization_id, sequence_type, financial_year, prefix, last_number)
SELECT
  om.organization_id,
  'employee',
  'ALL',
  COALESCE(os.employee_id_prefix, 'EMP'),
  COUNT(*)::INT
FROM organization_memberships om
LEFT JOIN organization_settings os ON os.organization_id = om.organization_id
GROUP BY om.organization_id, os.employee_id_prefix
ON CONFLICT (organization_id, sequence_type, financial_year, prefix)
DO UPDATE SET last_number = GREATEST(invoice_number_sequences.last_number, EXCLUDED.last_number);

-- 5. Performance indexes justified by hot Dashboard, Reports & Billing queries
CREATE INDEX IF NOT EXISTS idx_sales_invoices_org_status_date
  ON sales_invoices (organization_id, status, invoice_date DESC);

CREATE INDEX IF NOT EXISTS idx_sales_invoices_overdue
  ON sales_invoices (organization_id, due_date)
  WHERE status IN ('finalized', 'partially_paid') AND balance_due > 0;

CREATE INDEX IF NOT EXISTS idx_purchases_org_status_date
  ON purchases (organization_id, status, purchase_date DESC);

CREATE INDEX IF NOT EXISTS idx_expenses_org_status_date
  ON expenses (organization_id, status, expense_date DESC);

CREATE INDEX IF NOT EXISTS idx_product_batches_org_expiry
  ON product_batches (organization_id, expiry_date)
  WHERE quantity_available > 0 AND expiry_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_approval_requests_org_status
  ON approval_requests (organization_id, status);
