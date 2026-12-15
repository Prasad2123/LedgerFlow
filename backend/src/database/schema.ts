import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  smallint,
  integer,
  numeric,
  date,
  timestamp,
  jsonb,
  primaryKey,
  unique,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// ============================================================================
// 1. IDENTITY & ORGANIZATIONS
// ============================================================================

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  fullName: varchar('full_name', { length: 200 }).notNull(),
  phone: varchar('phone', { length: 30 }),
  emailVerified: boolean('email_verified').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  platformRole: varchar('platform_role', { length: 30 }).notNull().default('USER'),
  passwordHash: text('password_hash'),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  passwordUpdatedAt: timestamp('password_updated_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const authIdentities = pgTable(
  'auth_identities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 50 }).notNull(),
    providerUserId: varchar('provider_user_id', { length: 255 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_auth_provider_uid').on(t.provider, t.providerUserId),
    unique('uq_auth_user_provider').on(t.userId, t.provider),
  ],
);

export const organizations = pgTable('organizations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 200 }).notNull(),
  slug: varchar('slug', { length: 200 }).notNull().unique(),
  businessType: varchar('business_type', { length: 100 }).notNull().default('retail'),
  email: varchar('email', { length: 255 }),
  phone: varchar('phone', { length: 30 }),
  addressLine1: varchar('address_line1', { length: 300 }),
  addressLine2: varchar('address_line2', { length: 300 }),
  city: varchar('city', { length: 100 }),
  state: varchar('state', { length: 100 }),
  pinCode: varchar('pin_code', { length: 20 }),
  country: varchar('country', { length: 100 }).notNull().default('India'),
  gstRegistered: boolean('gst_registered').notNull().default(false),
  gstin: varchar('gstin', { length: 20 }),
  logoUrl: varchar('logo_url', { length: 500 }),
  currency: varchar('currency', { length: 10 }).notNull().default('INR'),
  timezone: varchar('timezone', { length: 100 }).notNull().default('Asia/Kolkata'),
  financialYearStartMonth: smallint('financial_year_start_month').notNull().default(4),
  ownerUserId: uuid('owner_user_id')
    .notNull()
    .references(() => users.id),
  isActive: boolean('is_active').notNull().default(true),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const organizationMemberships = pgTable(
  'organization_memberships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    isOwner: boolean('is_owner').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    invitedBy: uuid('invited_by').references(() => users.id),
    employeeCode: varchar('employee_code', { length: 40 }),
    department: varchar('department', { length: 120 }),
    designation: varchar('designation', { length: 120 }),
    assignedWarehouseId: uuid('assigned_warehouse_id'),
    lastPasswordResetAt: timestamp('last_password_reset_at', { withTimezone: true }),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_org_user_membership').on(t.organizationId, t.userId)],
);

export const permissions = pgTable('permissions', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 100 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  module: varchar('module', { length: 80 }).notNull(),
  description: text('description'),
});

export const roles = pgTable(
  'roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 80 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    isSystem: boolean('is_system').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_roles_org_code').on(t.organizationId, t.code)],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })],
);

export const membershipRoles = pgTable(
  'membership_roles',
  {
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => organizationMemberships.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.membershipId, t.roleId] })],
);

// ============================================================================
// 2. BUSINESS SETTINGS
// ============================================================================

export const organizationSettings = pgTable('organization_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .unique()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  allowNegativeStock: boolean('allow_negative_stock').notNull().default(false),
  taxInclusivePricing: boolean('tax_inclusive_pricing').notNull().default(false),
  defaultTaxRate: numeric('default_tax_rate', { precision: 7, scale: 4 }).notNull().default('18.0000'),
  dateFormat: varchar('date_format', { length: 30 }).notNull().default('DD/MM/YYYY'),
  language: varchar('language', { length: 20 }).notNull().default('en'),
  dashboardPreferences: jsonb('dashboard_preferences').notNull().default({}),
  notificationPreferences: jsonb('notification_preferences')
    .notNull()
    .default({ low_stock_alerts: false }),
  blockExpiredSales: boolean('block_expired_sales').notNull().default(true),
  discountApprovalThreshold: numeric('discount_approval_threshold', { precision: 7, scale: 4 })
    .notNull()
    .default('25.0000'),
  valuationMethod: varchar('valuation_method', { length: 40 }).notNull().default('weighted_average'),
  employeeIdPrefix: varchar('employee_id_prefix', { length: 20 }).notNull().default('EMP'),
  periodLockDate: date('period_lock_date'),
  modulePreferences: jsonb('module_preferences').notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userPreferences = pgTable('user_preferences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  organizationId: uuid('organization_id').references(() => organizations.id, { onDelete: 'cascade' }),
  theme: varchar('theme', { length: 20 }).notNull().default('system'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const invoiceSettings = pgTable('invoice_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .unique()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  invoicePrefix: varchar('invoice_prefix', { length: 20 }).notNull().default('INV'),
  purchasePrefix: varchar('purchase_prefix', { length: 20 }).notNull().default('PUR'),
  nextInvoiceNumber: integer('next_invoice_number').notNull().default(1),
  nextPurchaseNumber: integer('next_purchase_number').notNull().default(1),
  defaultPaymentTerms: varchar('default_payment_terms', { length: 100 }).default('Due on Receipt'),
  defaultNotes: text('default_notes'),
  showBusinessGstin: boolean('show_business_gstin').notNull().default(true),
  showBusinessAddress: boolean('show_business_address').notNull().default(true),
  showBankDetails: boolean('show_bank_details').notNull().default(false),
  bankDetails: text('bank_details'),
  footerText: text('footer_text'),
  signatureLabel: varchar('signature_label', { length: 120 }).default('Authorized Signatory'),
  showSignature: boolean('show_signature').notNull().default(true),
  printTemplate: varchar('print_template', { length: 30 }).notNull().default('classic'),
  paperSize: varchar('paper_size', { length: 20 }).notNull().default('A4'),
  visibleFields: jsonb('visible_fields')
    .notNull()
    .default({ hsn: true, discount: true, batch: true, upiQr: true, bankDetails: true }),
  signatureImageUrl: text('signature_image_url'),
  stampImageUrl: text('stamp_image_url'),
  seriesConfig: jsonb('series_config').notNull().default({}),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// 3. INVENTORY
// ============================================================================

export const productCategories = pgTable('product_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 150 }).notNull(),
  description: text('description'),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const units = pgTable(
  'units',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 80 }).notNull(),
    shortName: varchar('short_name', { length: 20 }).notNull(),
    isSystem: boolean('is_system').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_units_org_short').on(t.organizationId, t.shortName)],
);

export const warehouses = pgTable(
  'warehouses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 150 }).notNull(),
    code: varchar('code', { length: 40 }).notNull(),
    address: text('address'),
    city: varchar('city', { length: 100 }),
    state: varchar('state', { length: 100 }),
    pinCode: varchar('pin_code', { length: 20 }),
    contactPerson: varchar('contact_person', { length: 150 }),
    contactNumber: varchar('contact_number', { length: 30 }),
    isDefault: boolean('is_default').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_warehouses_org_code').on(t.organizationId, t.code)],
);

export const businessInventories = pgTable(
  'business_inventories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    inventoryId: uuid('inventory_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'cascade' }),
    isDefault: boolean('is_default').notNull().default(false),
    accessMode: varchar('access_mode', { length: 20 }).notNull().default('read_write'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_business_inventories_pair').on(t.businessId, t.inventoryId)],
);

export const products = pgTable('products', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  categoryId: uuid('category_id').references(() => productCategories.id),
  preferredSupplierId: uuid('preferred_supplier_id').references(() => suppliers.id, {
    onDelete: 'set null',
  }),
  unitId: uuid('unit_id')
    .notNull()
    .references(() => units.id),
  name: varchar('name', { length: 250 }).notNull(),
  sku: varchar('sku', { length: 100 }).notNull(),
  barcode: varchar('barcode', { length: 120 }),
  hsnSac: varchar('hsn_sac', { length: 30 }),
  hasVariants: boolean('has_variants').notNull().default(false),
  trackBatches: boolean('track_batches').notNull().default(false),
  description: text('description'),
  purchasePrice: numeric('purchase_price', { precision: 14, scale: 4 }).notNull().default('0'),
  sellingPrice: numeric('selling_price', { precision: 14, scale: 4 }),
  taxRate: numeric('tax_rate', { precision: 7, scale: 4 }).notNull().default('0'),
  isTaxExempt: boolean('is_tax_exempt').notNull().default(false),
  openingStock: numeric('opening_stock', { precision: 14, scale: 4 }).notNull().default('0'),
  minStockLevel: numeric('min_stock_level', { precision: 14, scale: 4 }).notNull().default('0'),
  imageUrl: varchar('image_url', { length: 500 }),
  status: varchar('status', { length: 30 }).notNull().default('active'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const productVariants = pgTable('product_variants', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 200 }).notNull(),
  sku: varchar('sku', { length: 100 }).notNull(),
  barcode: varchar('barcode', { length: 120 }),
  attributes: jsonb('attributes').notNull().default({}),
  purchasePrice: numeric('purchase_price', { precision: 14, scale: 4 }).notNull().default('0'),
  sellingPrice: numeric('selling_price', { precision: 14, scale: 4 }),
  minStockLevel: numeric('min_stock_level', { precision: 14, scale: 4 }).notNull().default('0'),
  status: varchar('status', { length: 30 }).notNull().default('active'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const productBatches = pgTable('product_batches', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  variantId: uuid('variant_id').references(() => productVariants.id, { onDelete: 'cascade' }),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id, { onDelete: 'cascade' }),
  batchNumber: varchar('batch_number', { length: 100 }).notNull(),
  quantityReceived: numeric('quantity_received', { precision: 14, scale: 4 }).notNull().default('0'),
  quantityAvailable: numeric('quantity_available', { precision: 14, scale: 4 }).notNull().default('0'),
  costPrice: numeric('cost_price', { precision: 14, scale: 4 }).notNull().default('0'),
  manufacturingDate: date('manufacturing_date'),
  expiryDate: date('expiry_date'),
  purchaseId: uuid('purchase_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const stockBalances = pgTable('stock_balances', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  variantId: uuid('variant_id').references(() => productVariants.id, { onDelete: 'cascade' }),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id, { onDelete: 'cascade' }),
  quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull().default('0'),
  inTransitQuantity: numeric('in_transit_quantity', { precision: 14, scale: 4 })
    .notNull()
    .default('0'),
  avgCost: numeric('avg_cost', { precision: 14, scale: 4 }).notNull().default('0'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const stockMovements = pgTable('stock_movements', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  businessId: uuid('business_id').references(() => organizations.id, { onDelete: 'set null' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  batchId: uuid('batch_id').references(() => productBatches.id),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  movementType: varchar('movement_type', { length: 40 }).notNull(),
  quantityChange: numeric('quantity_change', { precision: 14, scale: 4 }).notNull(),
  previousBalance: numeric('previous_balance', { precision: 14, scale: 4 }).notNull(),
  newBalance: numeric('new_balance', { precision: 14, scale: 4 }).notNull(),
  unitCostSnapshot: numeric('unit_cost_snapshot', { precision: 14, scale: 4 }),
  referenceType: varchar('reference_type', { length: 50 }),
  referenceId: uuid('reference_id'),
  referenceNumber: varchar('reference_number', { length: 80 }),
  remarks: text('remarks'),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// 4. CONTACTS
// ============================================================================

export const customers = pgTable('customers', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 200 }).notNull(),
  customerType: varchar('customer_type', { length: 30 }).notNull().default('retail'),
  phone: varchar('phone', { length: 30 }),
  email: varchar('email', { length: 255 }),
  billingAddress: text('billing_address'),
  shippingAddress: text('shipping_address'),
  gstin: varchar('gstin', { length: 20 }),
  state: varchar('state', { length: 100 }),
  pinCode: varchar('pin_code', { length: 20 }),
  openingBalance: numeric('opening_balance', { precision: 14, scale: 2 }).notNull().default('0'),
  creditLimit: numeric('credit_limit', { precision: 14, scale: 2 }).notNull().default('0'),
  paymentTerms: varchar('payment_terms', { length: 100 }).default('Due on Receipt'),
  notes: text('notes'),
  status: varchar('status', { length: 30 }).notNull().default('active'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const suppliers = pgTable('suppliers', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 200 }).notNull(),
  contactPerson: varchar('contact_person', { length: 200 }),
  phone: varchar('phone', { length: 30 }),
  email: varchar('email', { length: 255 }),
  address: text('address'),
  gstin: varchar('gstin', { length: 20 }),
  state: varchar('state', { length: 100 }),
  pinCode: varchar('pin_code', { length: 20 }),
  openingBalance: numeric('opening_balance', { precision: 14, scale: 2 }).notNull().default('0'),
  creditLimit: numeric('credit_limit', { precision: 14, scale: 2 }).notNull().default('0'),
  paymentTerms: varchar('payment_terms', { length: 100 }).default('Due on Receipt'),
  notes: text('notes'),
  status: varchar('status', { length: 30 }).notNull().default('active'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// 5. PURCHASES
// ============================================================================

export const purchases = pgTable(
  'purchases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    purchaseNumber: varchar('purchase_number', { length: 80 }).notNull(),
    purchaseOrderId: uuid('purchase_order_id').references((): AnyPgColumn => purchaseOrders.id),
    goodsReceiptId: uuid('goods_receipt_id').references((): AnyPgColumn => goodsReceipts.id),
    supplierInvoiceNumber: varchar('supplier_invoice_number', { length: 100 }),
    supplierInvoiceDate: date('supplier_invoice_date'),
    supplierNameSnapshot: varchar('supplier_name_snapshot', { length: 200 }).notNull(),
    supplierGstinSnapshot: varchar('supplier_gstin_snapshot', { length: 20 }),
    supplierStateSnapshot: varchar('supplier_state_snapshot', { length: 100 }),
    purchaseDate: date('purchase_date').notNull(),
    dueDate: date('due_date'),
    status: varchar('status', { length: 30 }).notNull().default('draft'),
    subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull().default('0'),
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    shippingCharges: numeric('shipping_charges', { precision: 14, scale: 2 }).notNull().default('0'),
    additionalCharges: numeric('additional_charges', { precision: 14, scale: 2 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    grandTotal: numeric('grand_total', { precision: 14, scale: 2 }).notNull().default('0'),
    paidAmount: numeric('paid_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    balanceDue: numeric('balance_due', { precision: 14, scale: 2 }).notNull().default('0'),
    notes: text('notes'),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    receivedBy: uuid('received_by').references(() => users.id),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_purchases_org_num').on(t.organizationId, t.purchaseNumber)],
);

export const purchaseItems = pgTable('purchase_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  purchaseId: uuid('purchase_id')
    .notNull()
    .references(() => purchases.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  batchId: uuid('batch_id').references(() => productBatches.id),
  productNameSnapshot: varchar('product_name_snapshot', { length: 250 }).notNull(),
  skuSnapshot: varchar('sku_snapshot', { length: 100 }).notNull(),
  unitNameSnapshot: varchar('unit_name_snapshot', { length: 40 }).notNull(),
  hsnSacSnapshot: varchar('hsn_sac_snapshot', { length: 30 }),
  quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
  unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 7, scale: 4 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull().default('0'),
});

// ============================================================================
// 6. SALES & INVOICING
// ============================================================================

export const invoiceNumberSequences = pgTable(
  'invoice_number_sequences',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    sequenceType: varchar('sequence_type', { length: 30 }).notNull().default('sales_invoice'),
    financialYear: varchar('financial_year', { length: 20 }).notNull(),
    prefix: varchar('prefix', { length: 20 }).notNull(),
    lastNumber: integer('last_number').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('uq_inv_seq_org_type_fy_prefix').on(
      t.organizationId,
      t.sequenceType,
      t.financialYear,
      t.prefix,
    ),
  ],
);

export const salesInvoices = pgTable(
  'sales_invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').references(() => customers.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    invoiceNumber: varchar('invoice_number', { length: 80 }).notNull(),
    financialYear: varchar('financial_year', { length: 20 }).notNull(),
    invoiceDate: date('invoice_date').notNull(),
    dueDate: date('due_date'),
    customerNameSnapshot: varchar('customer_name_snapshot', { length: 200 }).notNull(),
    customerPhoneSnapshot: varchar('customer_phone_snapshot', { length: 30 }),
    customerGstinSnapshot: varchar('customer_gstin_snapshot', { length: 20 }),
    customerStateSnapshot: varchar('customer_state_snapshot', { length: 100 }),
    billingAddressSnapshot: text('billing_address_snapshot'),
    shippingAddressSnapshot: text('shipping_address_snapshot'),
    placeOfSupply: varchar('place_of_supply', { length: 100 }),
    isInterState: boolean('is_inter_state').notNull().default(false),
    gstApplicable: boolean('gst_applicable').notNull().default(false),
    taxInclusive: boolean('tax_inclusive').notNull().default(false),
    status: varchar('status', { length: 30 }).notNull().default('draft'),
    subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull().default('0'),
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    taxableAmount: numeric('taxable_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    cgstAmount: numeric('cgst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    sgstAmount: numeric('sgst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    igstAmount: numeric('igst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    grandTotal: numeric('grand_total', { precision: 14, scale: 2 }).notNull().default('0'),
    paidAmount: numeric('paid_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    balanceDue: numeric('balance_due', { precision: 14, scale: 2 }).notNull().default('0'),
    costTotal: numeric('cost_total', { precision: 14, scale: 2 }).notNull().default('0'),
    notes: text('notes'),
    customerPoNumber: varchar('customer_po_number', { length: 100 }),
    paymentTerms: varchar('payment_terms', { length: 100 }),
    shippingCharges: numeric('shipping_charges', { precision: 14, scale: 2 }).notNull().default('0'),
    packagingCharges: numeric('packaging_charges', { precision: 14, scale: 2 }).notNull().default('0'),
    additionalCharges: numeric('additional_charges', { precision: 14, scale: 2 }).notNull().default('0'),
    termsAndConditions: text('terms_and_conditions'),
    internalRemarks: text('internal_remarks'),
    quotationId: uuid('quotation_id'),
    salesOrderId: uuid('sales_order_id'),
    docType: varchar('doc_type', { length: 40 }).notNull().default('tax_invoice'),
    currencyCode: varchar('currency_code', { length: 10 }).notNull().default('INR'),
    exchangeRate: numeric('exchange_rate', { precision: 12, scale: 4 }).notNull().default('1.0000'),
    lutBondNumber: varchar('lut_bond_number', { length: 100 }),
    portCode: varchar('port_code', { length: 40 }),
    shippingBillNumber: varchar('shipping_bill_number', { length: 80 }),
    shippingBillDate: date('shipping_bill_date'),
    parentInvoiceId: uuid('parent_invoice_id'),
    convertedInvoiceId: uuid('converted_invoice_id'),
    irn: varchar('irn', { length: 120 }),
    ackNumber: varchar('ack_number', { length: 80 }),
    ackDate: timestamp('ack_date', { withTimezone: true }),
    signedQr: text('signed_qr'),
    eInvoiceStatus: varchar('e_invoice_status', { length: 30 }).notNull().default('not_applicable'),
    bankAccountId: uuid('bank_account_id'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    cancellationReason: text('cancellation_reason'),
    finalizedAt: timestamp('finalized_at', { withTimezone: true }),
    finalizedBy: uuid('finalized_by').references(() => users.id),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_sales_inv_org_num').on(t.organizationId, t.invoiceNumber)],
);

export const salesInvoiceItems = pgTable('sales_invoice_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => salesInvoices.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  batchId: uuid('batch_id').references(() => productBatches.id),
  productNameSnapshot: varchar('product_name_snapshot', { length: 250 }).notNull(),
  skuSnapshot: varchar('sku_snapshot', { length: 100 }).notNull(),
  unitNameSnapshot: varchar('unit_name_snapshot', { length: 40 }).notNull(),
  hsnSacSnapshot: varchar('hsn_sac_snapshot', { length: 30 }),
  descriptionSnapshot: text('description_snapshot'),
  quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
  unitPrice: numeric('unit_price', { precision: 14, scale: 4 }).notNull(),
  costPriceSnapshot: numeric('cost_price_snapshot', { precision: 14, scale: 4 })
    .notNull()
    .default('0'),
  discountPercent: numeric('discount_percent', { precision: 7, scale: 4 }).notNull().default('0'),
  discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 7, scale: 4 }).notNull().default('0'),
  isTaxExempt: boolean('is_tax_exempt').notNull().default(false),
  taxableAmount: numeric('taxable_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  cgstRate: numeric('cgst_rate', { precision: 7, scale: 4 }).notNull().default('0'),
  cgstAmount: numeric('cgst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  sgstRate: numeric('sgst_rate', { precision: 7, scale: 4 }).notNull().default('0'),
  sgstAmount: numeric('sgst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  igstRate: numeric('igst_rate', { precision: 7, scale: 4 }).notNull().default('0'),
  igstAmount: numeric('igst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull().default('0'),
});

// ============================================================================
// 7. PAYMENTS
// ============================================================================

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    paymentNumber: varchar('payment_number', { length: 80 }).notNull(),
    direction: varchar('direction', { length: 20 }).notNull(),
    partyType: varchar('party_type', { length: 20 }).notNull(),
    customerId: uuid('customer_id').references(() => customers.id),
    supplierId: uuid('supplier_id').references(() => suppliers.id),
    paymentDate: date('payment_date').notNull(),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    paymentMethod: varchar('payment_method', { length: 40 }).notNull(),
    referenceNumber: varchar('reference_number', { length: 120 }),
    notes: text('notes'),
    bankAccountId: uuid('bank_account_id'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_payments_org_num').on(t.organizationId, t.paymentNumber)],
);

export const paymentAllocations = pgTable('payment_allocations', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  paymentId: uuid('payment_id')
    .notNull()
    .references(() => payments.id, { onDelete: 'cascade' }),
  salesInvoiceId: uuid('sales_invoice_id').references(() => salesInvoices.id),
  purchaseId: uuid('purchase_id').references(() => purchases.id),
  allocatedAmount: numeric('allocated_amount', { precision: 14, scale: 2 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const purchasePayments = pgTable(
  'purchase_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => purchases.id, { onDelete: 'cascade' }),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'cascade' }),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_purchase_payment_link').on(t.purchaseId, t.paymentId)],
);

// ============================================================================
// 8. SECURITY, AUDIT & IDEMPOTENCY
// ============================================================================

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => users.id),
  action: varchar('action', { length: 100 }).notNull(),
  entityType: varchar('entity_type', { length: 80 }).notNull(),
  entityId: uuid('entity_id'),
  metadata: jsonb('metadata').notNull().default({}),
  ipAddress: varchar('ip_address', { length: 64 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    scope: varchar('scope', { length: 80 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 160 }).notNull(),
    responseStatus: integer('response_status').notNull(),
    responseBody: jsonb('response_body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_idempotency_org_scope_key').on(t.organizationId, t.scope, t.idempotencyKey)],
);

// ============================================================================
// 9. PHASE 2 TABLES (TRANSFERS, COUNTS, QUOTATIONS, ORDERS, RETURNS, EXPENSES, APPROVALS, NOTIFICATIONS)
// ============================================================================

export const stockTransfers = pgTable(
  'stock_transfers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    transferNumber: varchar('transfer_number', { length: 80 }).notNull(),
    sourceWarehouseId: uuid('source_warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    destinationWarehouseId: uuid('destination_warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    status: varchar('status', { length: 30 }).notNull().default('draft'),
    notes: text('notes'),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    dispatchedBy: uuid('dispatched_by').references(() => users.id),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    receivedBy: uuid('received_by').references(() => users.id),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_transfers_org_num').on(t.organizationId, t.transferNumber)],
);

export const stockTransferItems = pgTable('stock_transfer_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  transferId: uuid('transfer_id')
    .notNull()
    .references(() => stockTransfers.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
  receivedQuantity: numeric('received_quantity', { precision: 14, scale: 4 }).notNull().default('0'),
});

export const stockCounts = pgTable(
  'stock_counts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    countNumber: varchar('count_number', { length: 80 }).notNull(),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    status: varchar('status', { length: 30 }).notNull().default('draft'),
    notes: text('notes'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_counts_org_num').on(t.organizationId, t.countNumber)],
);

export const stockCountItems = pgTable('stock_count_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  stockCountId: uuid('stock_count_id')
    .notNull()
    .references(() => stockCounts.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  expectedQuantity: numeric('expected_quantity', { precision: 14, scale: 4 }).notNull().default('0'),
  physicalQuantity: numeric('physical_quantity', { precision: 14, scale: 4 }).notNull().default('0'),
  varianceQuantity: numeric('variance_quantity', { precision: 14, scale: 4 }).notNull().default('0'),
  remarks: text('remarks'),
});

export const quotations = pgTable(
  'quotations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').references(() => customers.id),
    quotationNumber: varchar('quotation_number', { length: 80 }).notNull(),
    quotationDate: date('quotation_date').notNull(),
    expiryDate: date('expiry_date'),
    customerNameSnapshot: varchar('customer_name_snapshot', { length: 200 }).notNull(),
    placeOfSupply: varchar('place_of_supply', { length: 100 }),
    isInterState: boolean('is_inter_state').notNull().default(false),
    gstApplicable: boolean('gst_applicable').notNull().default(false),
    taxInclusive: boolean('tax_inclusive').notNull().default(false),
    status: varchar('status', { length: 30 }).notNull().default('draft'),
    subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull().default('0'),
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    grandTotal: numeric('grand_total', { precision: 14, scale: 2 }).notNull().default('0'),
    notes: text('notes'),
    termsAndConditions: text('terms_and_conditions'),
    convertedInvoiceId: uuid('converted_invoice_id').references(() => salesInvoices.id),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_quotations_org_num').on(t.organizationId, t.quotationNumber)],
);

export const quotationItems = pgTable('quotation_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  quotationId: uuid('quotation_id')
    .notNull()
    .references(() => quotations.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  productNameSnapshot: varchar('product_name_snapshot', { length: 250 }).notNull(),
  skuSnapshot: varchar('sku_snapshot', { length: 100 }).notNull(),
  unitNameSnapshot: varchar('unit_name_snapshot', { length: 40 }).notNull(),
  hsnSacSnapshot: varchar('hsn_sac_snapshot', { length: 30 }),
  quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
  unitPrice: numeric('unit_price', { precision: 14, scale: 4 }).notNull(),
  discountPercent: numeric('discount_percent', { precision: 7, scale: 4 }).notNull().default('0'),
  discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 7, scale: 4 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull().default('0'),
});

export const salesOrders = pgTable(
  'sales_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id').references(() => customers.id),
    quotationId: uuid('quotation_id').references(() => quotations.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    orderNumber: varchar('order_number', { length: 80 }).notNull(),
    orderDate: date('order_date').notNull(),
    expectedDeliveryDate: date('expected_delivery_date'),
    customerNameSnapshot: varchar('customer_name_snapshot', { length: 200 }).notNull(),
    placeOfSupply: varchar('place_of_supply', { length: 100 }),
    status: varchar('status', { length: 30 }).notNull().default('draft'),
    subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull().default('0'),
    discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
    grandTotal: numeric('grand_total', { precision: 14, scale: 2 }).notNull().default('0'),
    notes: text('notes'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('uq_sales_orders_org_num').on(t.organizationId, t.orderNumber)],
);

export const salesOrderItems = pgTable('sales_order_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  salesOrderId: uuid('sales_order_id')
    .notNull()
    .references(() => salesOrders.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  productNameSnapshot: varchar('product_name_snapshot', { length: 250 }).notNull(),
  skuSnapshot: varchar('sku_snapshot', { length: 100 }).notNull(),
  unitNameSnapshot: varchar('unit_name_snapshot', { length: 40 }).notNull(),
  quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
  fulfilledQuantity: numeric('fulfilled_quantity', { precision: 14, scale: 4 }).notNull().default('0'),
  unitPrice: numeric('unit_price', { precision: 14, scale: 4 }).notNull(),
  discountPercent: numeric('discount_percent', { precision: 7, scale: 4 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 7, scale: 4 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull().default('0'),
});

export const salesReturns = pgTable('sales_returns', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  salesInvoiceId: uuid('sales_invoice_id')
    .notNull()
    .references(() => salesInvoices.id),
  customerId: uuid('customer_id').references(() => customers.id),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  returnNumber: varchar('return_number', { length: 80 }).notNull(),
  returnDate: date('return_date').notNull(),
  reason: text('reason').notNull(),
  subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull().default('0'),
  cgstAmount: numeric('cgst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  sgstAmount: numeric('sgst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  igstAmount: numeric('igst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  status: varchar('status', { length: 30 }).notNull().default('completed'),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const salesReturnItems = pgTable('sales_return_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  salesReturnId: uuid('sales_return_id')
    .notNull()
    .references(() => salesReturns.id, { onDelete: 'cascade' }),
  invoiceItemId: uuid('invoice_item_id')
    .notNull()
    .references(() => salesInvoiceItems.id),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
  condition: varchar('condition', { length: 20 }).notNull().default('saleable'),
  unitPrice: numeric('unit_price', { precision: 14, scale: 4 }).notNull(),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull().default('0'),
});

export const creditNotes = pgTable('credit_notes', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  salesReturnId: uuid('sales_return_id')
    .notNull()
    .references(() => salesReturns.id),
  salesInvoiceId: uuid('sales_invoice_id')
    .notNull()
    .references(() => salesInvoices.id),
  customerId: uuid('customer_id').references(() => customers.id),
  creditNoteNumber: varchar('credit_note_number', { length: 80 }).notNull(),
  issueDate: date('issue_date').notNull(),
  totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  appliedAmount: numeric('applied_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  remainingAmount: numeric('remaining_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  status: varchar('status', { length: 30 }).notNull().default('issued'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const purchaseOrders = pgTable('purchase_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  supplierId: uuid('supplier_id')
    .notNull()
    .references(() => suppliers.id),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  poNumber: varchar('po_number', { length: 80 }).notNull(),
  orderDate: date('order_date').notNull(),
  expectedDate: date('expected_date'),
  supplierNameSnapshot: varchar('supplier_name_snapshot', { length: 200 }).notNull(),
  status: varchar('status', { length: 30 }).notNull().default('draft'),
  subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull().default('0'),
  discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  grandTotal: numeric('grand_total', { precision: 14, scale: 2 }).notNull().default('0'),
  notes: text('notes'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const purchaseOrderItems = pgTable('purchase_order_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  purchaseOrderId: uuid('purchase_order_id')
    .notNull()
    .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  productNameSnapshot: varchar('product_name_snapshot', { length: 250 }).notNull(),
  skuSnapshot: varchar('sku_snapshot', { length: 100 }).notNull(),
  unitNameSnapshot: varchar('unit_name_snapshot', { length: 40 }).notNull(),
  orderedQuantity: numeric('ordered_quantity', { precision: 14, scale: 4 }).notNull(),
  receivedQuantity: numeric('received_quantity', { precision: 14, scale: 4 }).notNull().default('0'),
  unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 7, scale: 4 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull().default('0'),
});

export const goodsReceipts = pgTable('goods_receipts', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  purchaseOrderId: uuid('purchase_order_id').references(() => purchaseOrders.id),
  supplierId: uuid('supplier_id')
    .notNull()
    .references(() => suppliers.id),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  grnNumber: varchar('grn_number', { length: 80 }).notNull(),
  receiptDate: date('receipt_date').notNull(),
  notes: text('notes'),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const goodsReceiptItems = pgTable('goods_receipt_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  goodsReceiptId: uuid('goods_receipt_id')
    .notNull()
    .references(() => goodsReceipts.id, { onDelete: 'cascade' }),
  purchaseOrderItemId: uuid('purchase_order_item_id').references(() => purchaseOrderItems.id),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  receivedQuantity: numeric('received_quantity', { precision: 14, scale: 4 }).notNull(),
  damagedQuantity: numeric('damaged_quantity', { precision: 14, scale: 4 }).notNull().default('0'),
  unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull(),
  batchNumber: varchar('batch_number', { length: 100 }),
  expiryDate: date('expiry_date'),
});

export const purchaseReturns = pgTable('purchase_returns', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  purchaseId: uuid('purchase_id')
    .notNull()
    .references(() => purchases.id),
  supplierId: uuid('supplier_id')
    .notNull()
    .references(() => suppliers.id),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  returnNumber: varchar('return_number', { length: 80 }).notNull(),
  returnDate: date('return_date').notNull(),
  reason: text('reason').notNull(),
  subtotal: numeric('subtotal', { precision: 14, scale: 2 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  status: varchar('status', { length: 30 }).notNull().default('completed'),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const purchaseReturnItems = pgTable('purchase_return_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  purchaseReturnId: uuid('purchase_return_id')
    .notNull()
    .references(() => purchaseReturns.id, { onDelete: 'cascade' }),
  purchaseItemId: uuid('purchase_item_id')
    .notNull()
    .references(() => purchaseItems.id),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  variantId: uuid('variant_id').references(() => productVariants.id),
  quantity: numeric('quantity', { precision: 14, scale: 4 }).notNull(),
  unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull(),
  taxAmount: numeric('tax_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 14, scale: 2 }).notNull().default('0'),
});

export const debitNotes = pgTable('debit_notes', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  purchaseReturnId: uuid('purchase_return_id')
    .notNull()
    .references(() => purchaseReturns.id),
  purchaseId: uuid('purchase_id')
    .notNull()
    .references(() => purchases.id),
  supplierId: uuid('supplier_id')
    .notNull()
    .references(() => suppliers.id),
  debitNoteNumber: varchar('debit_note_number', { length: 80 }).notNull(),
  issueDate: date('issue_date').notNull(),
  totalAmount: numeric('total_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  appliedAmount: numeric('applied_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  remainingAmount: numeric('remaining_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  status: varchar('status', { length: 30 }).notNull().default('issued'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const expenseCategories = pgTable('expense_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 120 }).notNull(),
  isSystem: boolean('is_system').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const expenses = pgTable('expenses', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  categoryId: uuid('category_id')
    .notNull()
    .references(() => expenseCategories.id),
  expenseNumber: varchar('expense_number', { length: 80 }).notNull(),
  expenseDate: date('expense_date').notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  paymentMethod: varchar('payment_method', { length: 40 }).notNull(),
  vendorPayee: varchar('vendor_payee', { length: 200 }),
  description: text('description'),
  referenceNumber: varchar('reference_number', { length: 120 }),
  receiptUrl: varchar('receipt_url', { length: 500 }),
  status: varchar('status', { length: 30 }).notNull().default('paid'),
  approvedBy: uuid('approved_by').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  bankAccountId: uuid('bank_account_id'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const customerPriceLists = pgTable('customer_price_lists', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 150 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const customerPriceListItems = pgTable('customer_price_list_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  priceListId: uuid('price_list_id')
    .notNull()
    .references(() => customerPriceLists.id, { onDelete: 'cascade' }),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  variantId: uuid('variant_id').references(() => productVariants.id, { onDelete: 'cascade' }),
  minQuantity: numeric('min_quantity', { precision: 14, scale: 4 }).notNull().default('1'),
  customPrice: numeric('custom_price', { precision: 14, scale: 4 }),
  discountPercent: numeric('discount_percent', { precision: 7, scale: 4 }).notNull().default('0'),
});

export const approvalRequests = pgTable('approval_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  entityType: varchar('entity_type', { length: 60 }).notNull(),
  entityId: uuid('entity_id').notNull(),
  referenceNumber: varchar('reference_number', { length: 80 }),
  requestedAction: varchar('requested_action', { length: 100 }).notNull(),
  requestedBy: uuid('requested_by')
    .notNull()
    .references(() => users.id),
  approverId: uuid('approver_id').references(() => users.id),
  status: varchar('status', { length: 30 }).notNull().default('pending'),
  reason: text('reason'),
  decisionNotes: text('decision_notes'),
  metadata: jsonb('metadata').notNull().default({}),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  eventType: varchar('event_type', { length: 60 }).notNull(),
  title: varchar('title', { length: 200 }).notNull(),
  message: text('message').notNull(),
  entityType: varchar('entity_type', { length: 60 }),
  entityId: uuid('entity_id'),
  dedupeKey: varchar('dedupe_key', { length: 160 }),
  isRead: boolean('is_read').notNull().default(false),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const partnerInquiries = pgTable('partner_inquiries', {
  id: uuid('id').defaultRandom().primaryKey(),
  fullName: varchar('full_name', { length: 200 }).notNull(),
  companyName: varchar('company_name', { length: 200 }).notNull(),
  email: varchar('email', { length: 255 }).notNull(),
  phone: varchar('phone', { length: 30 }),
  city: varchar('city', { length: 120 }),
  partnerType: varchar('partner_type', { length: 80 }).notNull().default('reseller'),
  message: text('message').notNull(),
  status: varchar('status', { length: 40 }).notNull().default('new'),
  ipHash: varchar('ip_hash', { length: 64 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});


// ============================================================================
// 10. FULL-SUITE ERP EXTENSION TABLES
// ============================================================================

export const recurringSchedules = pgTable('recurring_schedules', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  scheduleName: varchar('schedule_name', { length: 160 }).notNull(),
  customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  frequency: varchar('frequency', { length: 30 }).notNull(),
  startDate: date('start_date').notNull(),
  nextRunDate: date('next_run_date').notNull(),
  endDate: date('end_date'),
  lastRunAt: timestamp('last_run_at', { withTimezone: true }),
  autoFinalize: boolean('auto_finalize').notNull().default(false),
  status: varchar('status', { length: 20 }).notNull().default('active'),
  templatePayload: jsonb('template_payload').notNull().default({}),
  runCount: integer('run_count').notNull().default(0),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const jobWorkOrders = pgTable('job_work_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  jobNumber: varchar('job_number', { length: 80 }).notNull(),
  direction: varchar('direction', { length: 20 }).notNull().default('outward'),
  partyType: varchar('party_type', { length: 20 }).notNull().default('supplier'),
  customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  supplierId: uuid('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  partyNameSnapshot: varchar('party_name_snapshot', { length: 200 }).notNull(),
  warehouseId: uuid('warehouse_id').references(() => warehouses.id, { onDelete: 'set null' }),
  challanRef: varchar('challan_ref', { length: 80 }),
  issueDate: date('issue_date').notNull(),
  expectedReturnDate: date('expected_return_date'),
  completionDate: date('completion_date'),
  processType: varchar('process_type', { length: 120 }),
  status: varchar('status', { length: 30 }).notNull().default('open'),
  items: jsonb('items').notNull().default([]),
  totalValue: numeric('total_value', { precision: 14, scale: 2 }).notNull().default('0'),
  notes: text('notes'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tdsEntries = pgTable('tds_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  entryNumber: varchar('entry_number', { length: 80 }).notNull(),
  direction: varchar('direction', { length: 20 }).notNull().default('receivable'),
  customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  supplierId: uuid('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  salesInvoiceId: uuid('sales_invoice_id').references(() => salesInvoices.id, { onDelete: 'set null' }),
  purchaseId: uuid('purchase_id').references(() => purchases.id, { onDelete: 'set null' }),
  entryDate: date('entry_date').notNull(),
  sectionCode: varchar('section_code', { length: 30 }).notNull(),
  ratePercent: numeric('rate_percent', { precision: 6, scale: 3 }).notNull(),
  baseAmount: numeric('base_amount', { precision: 14, scale: 2 }).notNull(),
  tdsAmount: numeric('tds_amount', { precision: 14, scale: 2 }).notNull(),
  certificateNumber: varchar('certificate_number', { length: 100 }),
  notes: text('notes'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const bankAccounts = pgTable('bank_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  accountName: varchar('account_name', { length: 150 }).notNull(),
  accountType: varchar('account_type', { length: 20 }).notNull().default('bank'),
  bankName: varchar('bank_name', { length: 150 }),
  accountNumber: varchar('account_number', { length: 80 }),
  ifscCode: varchar('ifsc_code', { length: 30 }),
  branch: varchar('branch', { length: 120 }),
  upiId: varchar('upi_id', { length: 120 }),
  openingBalance: numeric('opening_balance', { precision: 14, scale: 2 }).notNull().default('0'),
  isDefault: boolean('is_default').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const bankReconciliations = pgTable('bank_reconciliations', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  bankAccountId: uuid('bank_account_id')
    .notNull()
    .references(() => bankAccounts.id, { onDelete: 'cascade' }),
  transactionType: varchar('transaction_type', { length: 30 }).notNull(),
  transactionId: uuid('transaction_id').notNull(),
  statementDate: date('statement_date').notNull(),
  reconciledBy: uuid('reconciled_by')
    .notNull()
    .references(() => users.id),
  reconciledAt: timestamp('reconciled_at', { withTimezone: true }).notNull().defaultNow(),
  notes: text('notes'),
});

export const accounts = pgTable('accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  code: varchar('code', { length: 40 }).notNull(),
  name: varchar('name', { length: 160 }).notNull(),
  accountGroup: varchar('account_group', { length: 30 }).notNull(),
  subGroup: varchar('sub_group', { length: 80 }),
  normalBalance: varchar('normal_balance', { length: 10 }).notNull(),
  openingBalance: numeric('opening_balance', { precision: 14, scale: 2 }).notNull().default('0'),
  description: text('description'),
  isSystem: boolean('is_system').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const journalVouchers = pgTable('journal_vouchers', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  voucherNumber: varchar('voucher_number', { length: 80 }).notNull(),
  voucherDate: date('voucher_date').notNull(),
  narration: text('narration').notNull(),
  totalDebit: numeric('total_debit', { precision: 14, scale: 2 }).notNull(),
  totalCredit: numeric('total_credit', { precision: 14, scale: 2 }).notNull(),
  status: varchar('status', { length: 20 }).notNull().default('posted'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const journalVoucherLines = pgTable('journal_voucher_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  voucherId: uuid('voucher_id')
    .notNull()
    .references(() => journalVouchers.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id')
    .notNull()
    .references(() => accounts.id),
  customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  supplierId: uuid('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  debitAmount: numeric('debit_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  creditAmount: numeric('credit_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  description: text('description'),
});

export const ewayBills = pgTable('eway_bills', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  salesInvoiceId: uuid('sales_invoice_id')
    .notNull()
    .references(() => salesInvoices.id, { onDelete: 'cascade' }),
  ewayBillNumber: varchar('eway_bill_number', { length: 80 }),
  transporterName: varchar('transporter_name', { length: 160 }),
  transporterId: varchar('transporter_id', { length: 40 }),
  vehicleNumber: varchar('vehicle_number', { length: 40 }),
  distanceKm: integer('distance_km').notNull().default(0),
  transportMode: varchar('transport_mode', { length: 20 }).notNull().default('road'),
  supplyType: varchar('supply_type', { length: 30 }).notNull().default('outward'),
  validUntil: date('valid_until'),
  status: varchar('status', { length: 20 }).notNull().default('generated'),
  nicPayload: jsonb('nic_payload').notNull().default({}),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const gstPortalRecords = pgTable('gst_portal_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  returnType: varchar('return_type', { length: 10 }).notNull(),
  filingPeriod: varchar('filing_period', { length: 10 }).notNull(),
  supplierGstin: varchar('supplier_gstin', { length: 20 }).notNull(),
  supplierName: varchar('supplier_name', { length: 200 }),
  invoiceNumber: varchar('invoice_number', { length: 80 }).notNull(),
  invoiceDate: date('invoice_date').notNull(),
  taxableAmount: numeric('taxable_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  cgstAmount: numeric('cgst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  sgstAmount: numeric('sgst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  igstAmount: numeric('igst_amount', { precision: 14, scale: 2 }).notNull().default('0'),
  totalTax: numeric('total_tax', { precision: 14, scale: 2 }).notNull().default('0'),
  invoiceTotal: numeric('invoice_total', { precision: 14, scale: 2 }).notNull().default('0'),
  matchedPurchaseId: uuid('matched_purchase_id').references(() => purchases.id, { onDelete: 'set null' }),
  matchStatus: varchar('match_status', { length: 30 }).notNull().default('missing_in_books'),
  rawData: jsonb('raw_data').notNull().default({}),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const paymentFollowupRules = pgTable('payment_followup_rules', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 140 }).notNull(),
  triggerType: varchar('trigger_type', { length: 20 }).notNull(),
  daysOffset: integer('days_offset').notNull().default(0),
  channel: varchar('channel', { length: 20 }).notNull().default('both'),
  subjectTemplate: varchar('subject_template', { length: 250 }).notNull(),
  messageTemplate: text('message_template').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const documentShareTokens = pgTable('document_share_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  token: varchar('token', { length: 128 }).notNull().unique(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  businessId: uuid('business_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  documentType: varchar('document_type', { length: 30 }).notNull(),
  documentId: uuid('document_id').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
