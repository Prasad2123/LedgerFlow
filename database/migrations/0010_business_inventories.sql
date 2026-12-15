-- 0010_business_inventories.sql
-- Many-to-Many Business <-> Inventory (Warehouse) linking for multi-business owners,
-- with shared inventory tracking and defense-in-depth RLS updates.

CREATE TABLE IF NOT EXISTS business_inventories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  inventory_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  access_mode VARCHAR(20) NOT NULL DEFAULT 'read_write'
    CHECK (access_mode IN ('read_write', 'sell_only', 'read_only')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (business_id, inventory_id)
);

CREATE INDEX IF NOT EXISTS idx_business_inventories_business
  ON business_inventories (business_id);

CREATE INDEX IF NOT EXISTS idx_business_inventories_inventory
  ON business_inventories (inventory_id);

ALTER TABLE stock_movements
  ADD COLUMN IF NOT EXISTS business_id UUID REFERENCES organizations(id) ON DELETE SET NULL;

UPDATE stock_movements
SET business_id = organization_id
WHERE business_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_stock_movements_business
  ON stock_movements (business_id, created_at DESC);

-- Backfill every existing warehouse as linked & read_write to its home organization
INSERT INTO business_inventories (business_id, inventory_id, is_default, access_mode)
SELECT organization_id, id, is_default, 'read_write'
FROM warehouses
ON CONFLICT (business_id, inventory_id) DO NOTHING;

-- ============================================================================
-- ROW-LEVEL SECURITY FOR SHARED MULTI-BUSINESS INVENTORIES
-- ============================================================================

ALTER TABLE business_inventories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON business_inventories;
CREATE POLICY tenant_isolation_policy ON business_inventories
  USING (
    NULLIF(current_setting('app.current_organization_id', true), '') IS NULL
    OR business_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  )
  WITH CHECK (
    NULLIF(current_setting('app.current_organization_id', true), '') IS NULL
    OR business_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  );

-- warehouses: readable if owned OR linked via business_inventories; writable by home org
DROP POLICY IF EXISTS tenant_isolation_policy ON warehouses;
DROP POLICY IF EXISTS tenant_isolation_select_policy ON warehouses;
DROP POLICY IF EXISTS tenant_isolation_insert_policy ON warehouses;
DROP POLICY IF EXISTS tenant_isolation_update_policy ON warehouses;
DROP POLICY IF EXISTS tenant_isolation_delete_policy ON warehouses;

CREATE POLICY tenant_isolation_select_policy ON warehouses FOR SELECT
  USING (
    organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM business_inventories bi
      WHERE bi.inventory_id = warehouses.id
        AND bi.business_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    )
  );
CREATE POLICY tenant_isolation_insert_policy ON warehouses FOR INSERT
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
CREATE POLICY tenant_isolation_update_policy ON warehouses FOR UPDATE
  USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
CREATE POLICY tenant_isolation_delete_policy ON warehouses FOR DELETE
  USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);

-- stock_balances: readable & atomically updatable by any business linked to that warehouse
DROP POLICY IF EXISTS tenant_isolation_policy ON stock_balances;
CREATE POLICY tenant_isolation_policy ON stock_balances
  USING (
    organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM business_inventories bi
      WHERE bi.inventory_id = stock_balances.warehouse_id
        AND bi.business_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    )
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM business_inventories bi
      WHERE bi.inventory_id = stock_balances.warehouse_id
        AND bi.business_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    )
  );

-- stock_movements: readable by linked businesses for shared audit visibility; inserted under acting business
DROP POLICY IF EXISTS tenant_isolation_policy ON stock_movements;
DROP POLICY IF EXISTS tenant_isolation_select_policy ON stock_movements;
DROP POLICY IF EXISTS tenant_isolation_insert_policy ON stock_movements;
CREATE POLICY tenant_isolation_select_policy ON stock_movements FOR SELECT
  USING (
    organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM business_inventories bi
      WHERE bi.inventory_id = stock_movements.warehouse_id
        AND bi.business_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    )
  );
CREATE POLICY tenant_isolation_insert_policy ON stock_movements FOR INSERT
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);

-- product_batches: shared warehouse batch visibility and deduction/receipt
DROP POLICY IF EXISTS tenant_isolation_policy ON product_batches;
CREATE POLICY tenant_isolation_policy ON product_batches
  USING (
    organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM business_inventories bi
      WHERE bi.inventory_id = product_batches.warehouse_id
        AND bi.business_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    )
  )
  WITH CHECK (
    organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM business_inventories bi
      WHERE bi.inventory_id = product_batches.warehouse_id
        AND bi.business_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    )
  );

-- products: readable if owned OR present in stock_balances of a warehouse linked to active business
DROP POLICY IF EXISTS tenant_isolation_policy ON products;
DROP POLICY IF EXISTS tenant_isolation_select_policy ON products;
DROP POLICY IF EXISTS tenant_isolation_insert_policy ON products;
DROP POLICY IF EXISTS tenant_isolation_update_policy ON products;
DROP POLICY IF EXISTS tenant_isolation_delete_policy ON products;
CREATE POLICY tenant_isolation_select_policy ON products FOR SELECT
  USING (
    organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM stock_balances sb
      INNER JOIN business_inventories bi ON bi.inventory_id = sb.warehouse_id
      WHERE sb.product_id = products.id
        AND bi.business_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    )
  );
CREATE POLICY tenant_isolation_insert_policy ON products FOR INSERT
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
CREATE POLICY tenant_isolation_update_policy ON products FOR UPDATE
  USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
CREATE POLICY tenant_isolation_delete_policy ON products FOR DELETE
  USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);

-- product_variants: readable when parent product is in shared warehouse stock
DROP POLICY IF EXISTS tenant_isolation_policy ON product_variants;
DROP POLICY IF EXISTS tenant_isolation_select_policy ON product_variants;
DROP POLICY IF EXISTS tenant_isolation_insert_policy ON product_variants;
DROP POLICY IF EXISTS tenant_isolation_update_policy ON product_variants;
DROP POLICY IF EXISTS tenant_isolation_delete_policy ON product_variants;
CREATE POLICY tenant_isolation_select_policy ON product_variants FOR SELECT
  USING (
    organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM stock_balances sb
      INNER JOIN business_inventories bi ON bi.inventory_id = sb.warehouse_id
      WHERE sb.product_id = product_variants.product_id
        AND bi.business_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    )
  );
CREATE POLICY tenant_isolation_insert_policy ON product_variants FOR INSERT
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
CREATE POLICY tenant_isolation_update_policy ON product_variants FOR UPDATE
  USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
CREATE POLICY tenant_isolation_delete_policy ON product_variants FOR DELETE
  USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);

-- units & product_categories: readable when referenced by a shared warehouse's home org
DROP POLICY IF EXISTS tenant_isolation_policy ON units;
DROP POLICY IF EXISTS tenant_isolation_select_policy ON units;
DROP POLICY IF EXISTS tenant_isolation_insert_policy ON units;
DROP POLICY IF EXISTS tenant_isolation_update_policy ON units;
DROP POLICY IF EXISTS tenant_isolation_delete_policy ON units;
CREATE POLICY tenant_isolation_select_policy ON units FOR SELECT
  USING (
    organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM products p
      WHERE p.unit_id = units.id
    )
  );
CREATE POLICY tenant_isolation_insert_policy ON units FOR INSERT
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
CREATE POLICY tenant_isolation_update_policy ON units FOR UPDATE
  USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
CREATE POLICY tenant_isolation_delete_policy ON units FOR DELETE
  USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_policy ON product_categories;
DROP POLICY IF EXISTS tenant_isolation_select_policy ON product_categories;
DROP POLICY IF EXISTS tenant_isolation_insert_policy ON product_categories;
DROP POLICY IF EXISTS tenant_isolation_update_policy ON product_categories;
DROP POLICY IF EXISTS tenant_isolation_delete_policy ON product_categories;
CREATE POLICY tenant_isolation_select_policy ON product_categories FOR SELECT
  USING (
    organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM products p
      WHERE p.category_id = product_categories.id
    )
  );
CREATE POLICY tenant_isolation_insert_policy ON product_categories FOR INSERT
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
CREATE POLICY tenant_isolation_update_policy ON product_categories FOR UPDATE
  USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
CREATE POLICY tenant_isolation_delete_policy ON product_categories FOR DELETE
  USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
