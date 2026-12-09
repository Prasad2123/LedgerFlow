-- 0009_optional_selling_price.sql
-- Make selling_price nullable on products and product_variants so owners can leave it unset and enter price during billing.
-- Also add optional preferred_supplier_id on products so products can be linked directly to a supplier.

ALTER TABLE products
  ALTER COLUMN selling_price DROP NOT NULL,
  ALTER COLUMN selling_price DROP DEFAULT;

ALTER TABLE product_variants
  ALTER COLUMN selling_price DROP NOT NULL,
  ALTER COLUMN selling_price DROP DEFAULT;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS preferred_supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_products_preferred_supplier
  ON products (organization_id, preferred_supplier_id)
  WHERE preferred_supplier_id IS NOT NULL;
