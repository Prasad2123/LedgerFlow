export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: Record<string, string[]>;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: ApiErrorPayload;
  deduplicated?: boolean;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedData<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  mustChangePassword?: boolean;
  role?: 'USER' | 'SUPER_ADMIN';
}

export interface OrganizationMembershipSummary {
  membershipId: string;
  organizationId: string;
  organizationName: string;
  slug: string;
  businessType?: string;
  city?: string | null;
  gstin?: string | null;
  currency: string;
  timezone: string;
  state: string | null;
  gstRegistered: boolean;
  isOwner: boolean;
  isActive: boolean;
}

export interface AuthMeData {
  user: UserProfile;
  role?: 'USER' | 'SUPER_ADMIN';
  memberships: OrganizationMembershipSummary[];
  activeOrganizationId: string | null;
  roles: string[];
  permissions: string[];
  requiresOnboarding: boolean;
}

export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  description: string | null;
  categoryId: string | null;
  categoryName: string | null;
  preferredSupplierId?: string | null;
  preferredSupplierName?: string | null;
  unitId: string;
  unitName: string;
  unitShortName: string;
  purchasePrice: string;
  sellingPrice: string | null;
  taxRate: string;
  isTaxExempt: boolean;
  openingStock: string;
  currentStock: string;
  minStockLevel: string;
  hsnSac?: string | null;
  hasVariants?: boolean;
  trackBatches?: boolean;
  imageUrl: string | null;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
}

export interface Unit {
  id: string;
  name: string;
  shortName: string;
  isSystem: boolean;
  isActive: boolean;
}

export interface Customer {
  id: string;
  name: string;
  customerType: string;
  phone: string | null;
  email: string | null;
  billingAddress: string | null;
  shippingAddress: string | null;
  gstin: string | null;
  state: string | null;
  pinCode: string | null;
  openingBalance: string;
  creditLimit?: string;
  paymentTerms?: string | null;
  outstandingAmount?: string;
  notes: string | null;
  status: 'active' | 'archived';
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  state: string | null;
  pinCode: string | null;
  openingBalance: string;
  creditLimit?: string;
  paymentTerms?: string | null;
  outstandingAmount?: string;
  notes: string | null;
  status: 'active' | 'archived';
}

export interface SalesInvoice {
  id: string;
  customerId: string | null;
  invoiceNumber: string;
  docType?: string;
  currencyCode?: string;
  exchangeRate?: string;
  lutBondNumber?: string | null;
  portCode?: string | null;
  shippingBillNumber?: string | null;
  shippingBillDate?: string | null;
  parentInvoiceId?: string | null;
  convertedInvoiceId?: string | null;
  irn?: string | null;
  ackNumber?: string | null;
  signedQr?: string | null;
  eInvoiceStatus?: string;
  financialYear: string;
  invoiceDate: string;
  dueDate: string | null;
  customerNameSnapshot: string;
  customerPhoneSnapshot: string | null;
  customerGstinSnapshot: string | null;
  customerStateSnapshot: string | null;
  billingAddressSnapshot: string | null;
  placeOfSupply: string | null;
  isInterState: boolean;
  gstApplicable: boolean;
  taxInclusive: boolean;
  status: 'draft' | 'finalized' | 'partially_paid' | 'paid' | 'cancelled' | 'converted' | 'dispatched';
  subtotal: string;
  discountAmount: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  grandTotal: string;
  paidAmount: string;
  balanceDue: string;
  notes: string | null;
  cancellationReason: string | null;
  createdAt: string;
}

export interface SalesInvoiceItem {
  id: string;
  productId: string;
  productNameSnapshot: string;
  skuSnapshot: string;
  unitNameSnapshot: string;
  descriptionSnapshot: string | null;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  discountAmount: string;
  taxRate: string;
  isTaxExempt: boolean;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  lineTotal: string;
}

export interface Purchase {
  id: string;
  supplierId: string;
  purchaseNumber: string;
  supplierInvoiceNumber: string | null;
  supplierNameSnapshot: string;
  purchaseDate: string;
  dueDate: string | null;
  status: 'draft' | 'received' | 'partially_paid' | 'paid' | 'cancelled';
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  grandTotal: string;
  paidAmount: string;
  balanceDue: string;
  notes: string | null;
  receivedAt: string | null;
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  paymentNumber: string;
  direction: 'incoming' | 'outgoing';
  partyType: 'customer' | 'supplier';
  customerId: string | null;
  customerName: string | null;
  customerPhone?: string | null;
  supplierId: string | null;
  supplierName: string | null;
  paymentDate: string;
  amount: string;
  paymentMethod: 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque' | 'other';
  referenceNumber: string | null;
  notes: string | null;
  createdAt: string;
}

export interface Warehouse {
  id: string;
  organizationId?: string;
  ownerBusinessName?: string;
  name: string;
  code: string;
  address: string | null;
  contactPerson: string | null;
  contactNumber: string | null;
  isDefault: boolean;
  accessMode?: 'read_write' | 'sell_only' | 'read_only';
  isShared?: boolean;
  isActive: boolean;
  totalUnits?: string;
  totalInTransit?: string;
  totalValuation?: string;
  skuCount?: number;
}

export interface ProductVariant {
  id: string;
  productId: string;
  variantName: string;
  sku: string;
  barcode: string | null;
  attributes: Record<string, string>;
  purchasePrice: string;
  sellingPrice: string | null;
  status: string;
  currentStock?: string;
}

export interface ProductBatch {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  variantId: string | null;
  variantName: string | null;
  warehouseId: string;
  warehouseName: string;
  batchNumber: string;
  manufacturingDate: string | null;
  expiryDate: string | null;
  costPrice: string;
  quantityReceived: string;
  quantityAvailable: string;
  stockValue: string;
  isExpired: boolean;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  isSystem: boolean;
  isActive: boolean;
}

export interface Expense {
  id: string;
  expenseNumber: string;
  expenseDate: string;
  categoryId: string;
  categoryName: string;
  vendorName: string | null;
  title: string | null;
  amount: string;
  totalAmount: string;
  paymentMethod: string;
  referenceNumber: string | null;
  status: string;
  createdByName: string;
}

export interface ApprovalRequest {
  id: string;
  requestType: string;
  entityType: string;
  entityId: string;
  entityNumber: string | null;
  requestedAction: string;
  requestedByName: string;
  status: 'pending' | 'approved' | 'rejected';
  reason: string | null;
  reviewNotes: string | null;
  createdAt: string;
}

