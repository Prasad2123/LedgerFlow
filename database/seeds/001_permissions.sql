-- Seed: 001_permissions.sql
-- Description: System-wide RBAC permissions catalog (Phase 1 + Phase 2 idempotent)

INSERT INTO permissions (code, name, module, description) VALUES
  ('dashboard:view', 'View Dashboard', 'dashboard', 'Access business dashboard and live KPIs'),
  ('products:view', 'View Products', 'products', 'View product catalog, variants, categories, and units'),
  ('products:create', 'Create Products', 'products', 'Create new products, variants, categories, and units'),
  ('products:update', 'Modify Products', 'products', 'Edit or archive products, variants, categories, and units'),
  ('inventory:view', 'View Inventory', 'inventory', 'View stock balances, batches, and movement history'),
  ('inventory:adjust', 'Adjust Stock', 'inventory', 'Perform manual adjustments and stock counts'),
  ('warehouses:manage', 'Manage Warehouses', 'inventory', 'Create and manage warehouses'),
  ('transfers:manage', 'Manage Stock Transfers', 'inventory', 'Create, dispatch, and receive warehouse stock transfers'),
  ('customers:manage', 'Manage Customers', 'customers', 'Create, update, archive, and manage customer price lists'),
  ('suppliers:manage', 'Manage Suppliers', 'suppliers', 'Create, update, archive, and view suppliers'),
  ('purchases:manage', 'Manage Purchases', 'purchases', 'Create purchase orders, goods receipts, and purchase bills'),
  ('purchase_returns:manage', 'Manage Purchase Returns', 'purchases', 'Create purchase returns and debit notes'),
  ('quotations:manage', 'Manage Quotations', 'sales', 'Create, edit, print, and convert sales quotations'),
  ('sales_orders:manage', 'Manage Sales Orders', 'sales', 'Create, confirm, and fulfill sales orders'),
  ('sales:view', 'View Sales Invoices', 'sales', 'View and print sales invoices'),
  ('sales:create', 'Create Sales Invoices', 'sales', 'Create and finalize sales invoices'),
  ('sales:cancel', 'Cancel Sales Invoices', 'sales', 'Cancel finalized invoices and reverse stock'),
  ('sales_returns:manage', 'Manage Sales Returns', 'sales', 'Create sales returns and credit notes'),
  ('payments:manage', 'Record Payments', 'payments', 'View and record customer receipts and supplier payments'),
  ('expenses:manage', 'Manage Expenses', 'finance', 'Create and manage operating expenses and categories'),
  ('approvals:manage', 'Manage Approvals', 'approvals', 'Approve or reject pending discount, stock, and expense requests'),
  ('reports:view', 'View Reports', 'reports', 'Access financial, inventory, GST, and ageing reports'),
  ('staff:manage', 'Manage Staff & Roles', 'team', 'Invite staff, manage memberships, and assign role permissions'),
  ('settings:manage', 'Manage Business Settings', 'settings', 'Update business profile, tax settings, invoice settings, and preferences')
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  module = EXCLUDED.module,
  description = EXCLUDED.description;
