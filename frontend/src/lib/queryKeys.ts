export type EntityRootKey =
  | 'products'
  | 'suppliers'
  | 'customers'
  | 'categories'
  | 'units'
  | 'warehouses'
  | 'inventories'
  | 'invoices'
  | 'quotations'
  | 'salesOrders'
  | 'creditNotes'
  | 'salesReturns'
  | 'purchases'
  | 'purchaseOrders'
  | 'expenses'
  | 'transfers'
  | 'businesses'
  | 'payments'
  | 'settings'
  | 'dashboard'
  | 'reports'
  | 'admin';

export const queryKeys = {
  products: {
    all: ['products'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['products', businessId ?? null, filters ?? {}] as const,
    selector: (businessId?: string | null, scope = 'select') =>
      ['products', businessId ?? null, scope] as const,
    detail: (businessId?: string | null, id?: string) =>
      ['products', businessId ?? null, 'detail', id ?? ''] as const,
  },
  suppliers: {
    all: ['suppliers'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['suppliers', businessId ?? null, filters ?? {}] as const,
    selector: (businessId?: string | null, scope = 'select') =>
      ['suppliers', businessId ?? null, scope] as const,
  },
  customers: {
    all: ['customers'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['customers', businessId ?? null, filters ?? {}] as const,
    selector: (businessId?: string | null, scope = 'select') =>
      ['customers', businessId ?? null, scope] as const,
  },
  categories: {
    all: ['categories'] as const,
    list: (businessId?: string | null) => ['categories', businessId ?? null] as const,
  },
  units: {
    all: ['units'] as const,
    list: (businessId?: string | null) => ['units', businessId ?? null] as const,
  },
  warehouses: {
    all: ['warehouses'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['warehouses', businessId ?? null, filters ?? {}] as const,
    pool: (businessId?: string | null) =>
      ['warehouses', businessId ?? null, 'owner-pool'] as const,
  },
  inventories: {
    all: ['inventories'] as const,
    overview: (businessId?: string | null, filters?: unknown) =>
      ['inventories', businessId ?? null, 'overview', filters ?? {}] as const,
    movements: (businessId?: string | null, filters?: unknown) =>
      ['inventories', businessId ?? null, 'movements', filters ?? {}] as const,
  },
  invoices: {
    all: ['invoices'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['invoices', businessId ?? null, filters ?? {}] as const,
    detail: (businessId?: string | null, id?: string) =>
      ['invoices', businessId ?? null, 'detail', id ?? ''] as const,
  },
  quotations: {
    all: ['quotations'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['quotations', businessId ?? null, filters ?? {}] as const,
  },
  salesOrders: {
    all: ['salesOrders'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['salesOrders', businessId ?? null, filters ?? {}] as const,
  },
  creditNotes: {
    all: ['creditNotes'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['creditNotes', businessId ?? null, filters ?? {}] as const,
  },
  salesReturns: {
    all: ['salesReturns'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['salesReturns', businessId ?? null, filters ?? {}] as const,
  },
  purchases: {
    all: ['purchases'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['purchases', businessId ?? null, filters ?? {}] as const,
  },
  purchaseOrders: {
    all: ['purchaseOrders'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['purchaseOrders', businessId ?? null, filters ?? {}] as const,
  },
  expenses: {
    all: ['expenses'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['expenses', businessId ?? null, filters ?? {}] as const,
  },
  transfers: {
    all: ['transfers'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['transfers', businessId ?? null, filters ?? {}] as const,
  },
  businesses: {
    all: ['businesses'] as const,
    list: () => ['businesses'] as const,
  },
  payments: {
    all: ['payments'] as const,
    list: (businessId?: string | null, filters?: unknown) =>
      ['payments', businessId ?? null, filters ?? {}] as const,
  },
  dashboard: {
    all: ['dashboard'] as const,
  },
  reports: {
    all: ['reports'] as const,
  },
  admin: {
    all: ['admin'] as const,
  },
} as const;

const LEGACY_PREFIXES_BY_ENTITY: Record<EntityRootKey, readonly string[]> = {
  products: [
    'products',
    'product',
    'product-variants',
    'product-batches',
    'product-movements',
    'batches',
    'global-search',
  ],
  suppliers: [
    'suppliers',
    'supplier-detail',
    'ledger-suppliers',
    'ageing-payables',
    'global-search',
  ],
  customers: [
    'customers',
    'customer-detail',
    'ledger-customers',
    'price-lists',
    'ageing-receivables',
    'global-search',
  ],
  categories: ['categories'],
  units: ['units'],
  warehouses: ['warehouses', 'warehouse-stock'],
  inventories: [
    'inventories',
    'inventory',
    'inventory-overview',
    'inventory-movements',
    'stock-count',
    'stock-counts',
    'batches',
    'warehouses',
    'warehouse-stock',
  ],
  invoices: [
    'invoices',
    'sales-invoices',
    'invoice-detail',
    'invoice-for-return',
    'invoices-for-return',
    'invoices-cpay',
    'invoices-adj-lookup',
    'sales-docs',
    'sales-recurring',
    'sales-job-work',
    'sales-einvoice',
    'eway-bills',
    'gst-overview',
    'global-search',
  ],
  quotations: ['quotations', 'quotation'],
  salesOrders: ['salesOrders', 'sales-orders', 'sales-order'],
  creditNotes: ['creditNotes', 'credit-notes'],
  salesReturns: ['salesReturns', 'sales-returns'],
  purchases: [
    'purchases',
    'purchase-detail',
    'purchase-for-return',
    'purchases-for-return',
    'purchase-returns',
    'debit-notes',
    'goods-receipts',
    'goods-receipt',
    'purchases-payouts',
    'gst-overview',
    'gstr-portal',
  ],
  purchaseOrders: ['purchaseOrders', 'purchase-orders', 'purchase-order', 'po-for-grn', 'approvals'],
  expenses: ['expenses', 'expenses-summary', 'expense-categories', 'approvals'],
  transfers: ['transfers', 'transfer'],
  businesses: ['businesses', 'warehouses-owner-pool', 'org-current'],
  payments: ['payments', 'customer-payments-list', 'supplier-payments-list', 'tds-receivable', 'bank-tx', 'bank-accounts', 'party-ledger'],
  settings: ['org-current', 'org-doc-designer', 'org-signatory', 'org-series', 'org-mod-prefs', 'org-period-lock', 'payment-followups', 'staff', 'roles', 'roles-perms'],
  dashboard: ['dashboard', 'dashboard-summary', 'dashboard-activity', 'dashboard-charts', 'notifications-bell', 'notifications-page'],
  reports: ['reports', 'report', 'business-analytics', 'financial-statements', 'ageing-receivables', 'ageing-payables'],
  admin: ['admin', 'admin-overview', 'admin-owners', 'admin-owner-detail', 'admin-activity', 'admin-profit-share'],
};

export function matchesEntityQueryKey(
  queryKey: readonly unknown[],
  entity: EntityRootKey,
): boolean {
  const head = String(queryKey[0] ?? '');
  if (!head) return false;
  const prefixes = LEGACY_PREFIXES_BY_ENTITY[entity];
  return prefixes.some((prefix) => head === prefix || head.startsWith(`${prefix}-`));
}
