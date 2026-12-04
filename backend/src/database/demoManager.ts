import crypto from 'node:crypto';
import { eq, inArray, sql } from 'drizzle-orm';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { authIdentities, organizationMemberships, organizations, roles, users } from './schema.js';
import { CustomerService } from '../modules/customers/customer.service.js';
import { ExpenseService } from '../modules/expenses/expense.service.js';
import { GoodsReceiptService } from '../modules/goodsReceipts/goodsReceipt.service.js';
import { OrganizationService } from '../modules/organizations/organization.service.js';
import { PaymentService } from '../modules/payments/payment.service.js';
import { ProductService } from '../modules/products/product.service.js';
import { PurchaseOrderService } from '../modules/purchaseOrders/purchaseOrder.service.js';
import { PurchaseReturnService } from '../modules/purchaseReturns/purchaseReturn.service.js';
import { PurchaseService } from '../modules/purchases/purchase.service.js';
import { QuotationService } from '../modules/quotations/quotation.service.js';
import { SalesService } from '../modules/sales/sales.service.js';
import { SalesOrderService } from '../modules/salesOrders/salesOrder.service.js';
import { SalesReturnService } from '../modules/salesReturns/salesReturn.service.js';
import { SupplierService } from '../modules/suppliers/supplier.service.js';
import { TransferService } from '../modules/transfers/transfer.service.js';
import { WarehouseService } from '../modules/warehouses/warehouse.service.js';
import type { AuthProvider, DatabaseProvider } from '../providers/interfaces.js';
import { todayIsoDate } from '../utils/money.js';

export const DEMO_ORG_SLUG = 'hardware-shop-demo';
export const DEMO_ORG_NAME = 'Hardware Shop Demo';

export interface DemoAccountSpec {
  email: string;
  fullName: string;
  roleCode: 'business_owner' | 'cashier' | 'stock_manager' | 'accountant';
  designation: string;
  department: string;
}

export const DEMO_ACCOUNTS: readonly DemoAccountSpec[] = [
  {
    email: 'demo-owner@ledgerflow.local',
    fullName: 'Vikram Mehta (Demo Owner)',
    roleCode: 'business_owner',
    designation: 'Business Owner',
    department: 'Management',
  },
  {
    email: 'demo-cashier@ledgerflow.local',
    fullName: 'Ananya Verma (Demo Billing)',
    roleCode: 'cashier',
    designation: 'Billing Executive',
    department: 'Sales Counter',
  },
  {
    email: 'demo-stock@ledgerflow.local',
    fullName: 'Rohan Nair (Demo Stock)',
    roleCode: 'stock_manager',
    designation: 'Warehouse Supervisor',
    department: 'Inventory',
  },
  {
    email: 'demo-accountant@ledgerflow.local',
    fullName: 'Neha Kulkarni (Demo Accounts)',
    roleCode: 'accountant',
    designation: 'Senior Accountant',
    department: 'Finance',
  },
];

function assertDemoAllowed(options?: { allowInTest?: boolean }): void {
  if (env.NODE_ENV === 'production' || process.env.NODE_ENV === 'production') {
    throw new Error('Demo data operations are forbidden in production environments');
  }
  if (!env.DEMO_DATA_ENABLED && !(options?.allowInTest && env.NODE_ENV === 'test')) {
    throw new Error('Demo data is disabled. Set DEMO_DATA_ENABLED=true in local development .env to seed demo records.');
  }
}

async function ensureAuthAndDbUser(
  dbProvider: DatabaseProvider,
  authProvider: AuthProvider,
  spec: { email: string; fullName: string; password: string },
): Promise<{ userId: string; providerUserId: string }> {
  const email = spec.email.trim().toLowerCase();

  let providerUserId = '';
  let providerName = authProvider.providerName;

  if (authProvider.provisionEmployeeUser) {
    const res = await authProvider.provisionEmployeeUser({
      email,
      fullName: spec.fullName,
      password: spec.password,
      emailConfirm: true,
    });
    providerUserId = res.identity.providerUserId;
    providerName = res.identity.provider;
  } else {
    const res = await authProvider.signUp({
      email,
      password: spec.password,
      fullName: spec.fullName,
    });
    providerUserId = res.identity.providerUserId;
    providerName = res.identity.provider;
  }

  const userId = await dbProvider.transaction(async (tx) => {
    const [existing] = await tx.select().from(users).where(eq(users.email, email)).limit(1);
    let uid: string;
    if (existing) {
      uid = existing.id;
      await tx
        .update(users)
        .set({
          fullName: spec.fullName,
          isActive: true,
          emailVerified: true,
          mustChangePassword: false,
          updatedAt: new Date(),
        })
        .where(eq(users.id, uid));
    } else {
      const [created] = await tx
        .insert(users)
        .values({
          email,
          fullName: spec.fullName,
          emailVerified: true,
          isActive: true,
          mustChangePassword: false,
        })
        .returning();
      uid = created.id;
    }

    await tx
      .insert(authIdentities)
      .values({
        userId: uid,
        provider: providerName,
        providerUserId,
      })
      .onConflictDoUpdate({
        target: [authIdentities.userId, authIdentities.provider],
        set: { providerUserId },
      });

    return uid;
  });

  return { userId, providerUserId };
}

export async function seedDemoData(
  dbProvider: DatabaseProvider,
  authProvider: AuthProvider,
  options?: { allowInTest?: boolean; passwordOverride?: string },
): Promise<{
  alreadySeeded: boolean;
  organizationId: string;
  organizationName: string;
  accounts: Array<{ email: string; roleCode: string }>;
  counts: { products: number; invoices: number; purchases: number; customers: number; suppliers: number };
}> {
  assertDemoAllowed(options);

  const demoPassword =
    options?.passwordOverride ||
    env.DEMO_SEED_PASSWORD?.trim() ||
    `Demo!${crypto.randomBytes(6).toString('hex')}9`;

  const [existingDemoOrg] = await dbProvider.db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, DEMO_ORG_SLUG))
    .limit(1);

  if (existingDemoOrg) {
    const prodCountRes = await dbProvider.db.execute(
      sql`SELECT COUNT(*)::int AS cnt FROM products WHERE organization_id = ${existingDemoOrg.id} AND deleted_at IS NULL`,
    );
    const existingProdCount = Number((prodCountRes.rows[0] as { cnt?: number } | undefined)?.cnt ?? 0);
    if (existingProdCount > 0) {
      return {
        alreadySeeded: true,
        organizationId: existingDemoOrg.id,
        organizationName: existingDemoOrg.name,
        accounts: DEMO_ACCOUNTS.map((a) => ({ email: a.email, roleCode: a.roleCode })),
        counts: { products: existingProdCount, invoices: 0, purchases: 0, customers: 0, suppliers: 0 },
      };
    }
  }

  const orgService = new OrganizationService(dbProvider, authProvider);
  const warehouseService = new WarehouseService(dbProvider);
  const productService = new ProductService(dbProvider);
  const customerService = new CustomerService(dbProvider);
  const supplierService = new SupplierService(dbProvider);
  const purchaseService = new PurchaseService(dbProvider);
  const poService = new PurchaseOrderService(dbProvider);
  const grnService = new GoodsReceiptService(dbProvider);
  const quotationService = new QuotationService(dbProvider);
  const salesOrderService = new SalesOrderService(dbProvider);
  const salesService = new SalesService(dbProvider);
  const paymentService = new PaymentService(dbProvider);
  const expenseService = new ExpenseService(dbProvider);
  const salesReturnService = new SalesReturnService(dbProvider);
  const purchaseReturnService = new PurchaseReturnService(dbProvider);
  const transferService = new TransferService(dbProvider);

  const ownerSpec = DEMO_ACCOUNTS[0];
  const ownerAuth = await ensureAuthAndDbUser(dbProvider, authProvider, {
    email: ownerSpec.email,
    fullName: ownerSpec.fullName,
    password: demoPassword,
  });

  const org = existingDemoOrg
    ? existingDemoOrg
    : await orgService.createOrganizationFromOnboarding(ownerAuth.userId, {
        ownerFullName: ownerSpec.fullName,
        ownerPhone: '9800001001',
        businessName: DEMO_ORG_NAME,
        businessType: 'retail',
        addressLine1: '42 Industrial Estate, Peenya',
        city: 'Bengaluru',
        state: 'Karnataka',
        pinCode: '560058',
        country: 'India',
        gstRegistered: true,
        gstin: '29DEMO0000A1Z5',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        financialYearStartMonth: 4,
        invoicePrefix: 'DINV',
        defaultPaymentTerms: 'Net 15',
      });

  await dbProvider.db
    .update(organizations)
    .set({ slug: DEMO_ORG_SLUG, isDemo: true, updatedAt: new Date() })
    .where(eq(organizations.id, org.id));

  const rolesList = await dbProvider.withTenant(org.id, (tx) =>
    tx.select().from(roles).where(eq(roles.organizationId, org.id)),
  );
  const roleByCode = new Map(rolesList.map((r) => [r.code, r]));

  for (const acc of DEMO_ACCOUNTS.slice(1)) {
    const targetRole = roleByCode.get(acc.roleCode);
    if (!targetRole) continue;
    try {
      const createdStaff = await orgService.inviteOrAddStaff(org.id, ownerAuth.userId, {
        email: acc.email,
        fullName: acc.fullName,
        roleId: targetRole.id,
        department: acc.department,
        designation: acc.designation,
        passwordMode: 'manual',
        initialPassword: demoPassword,
      });
      // Mark demo staff passwords ready to sign in without forced rotation friction
      await dbProvider.db
        .update(users)
        .set({ mustChangePassword: false, updatedAt: new Date() })
        .where(eq(users.email, createdStaff.email.toLowerCase()));
    } catch {
      // Idempotent guard if demo staff already linked
    }
  }

  const whList = await warehouseService.listWarehouses(org.id);
  const mainWh = whList[0];
  const branchWh = await warehouseService.createWarehouse(org.id, ownerAuth.userId, {
    name: 'Store Branch',
    code: 'BR02',
    address: 'MG Road Counter, Bengaluru',
  });

  const unitsList = await productService.listUnits(org.id);
  const pcsUnit = unitsList.find((u) => u.shortName === 'PCS') ?? unitsList[0];

  const catAccessories = await productService.createCategory(org.id, ownerAuth.userId, {
    name: 'Computer Accessories',
    description: 'Input devices, cables, storage',
  });
  const catNetworking = await productService.createCategory(org.id, ownerAuth.userId, {
    name: 'Networking',
    description: 'Routers and switches',
  });
  const catElectronics = await productService.createCategory(org.id, ownerAuth.userId, {
    name: 'Electronics',
    description: 'Laptops and monitors',
  });
  const catOffice = await productService.createCategory(org.id, ownerAuth.userId, {
    name: 'Office Equipment',
    description: 'Printers and office hardware',
  });

  const productDefs = [
    { name: 'Laptop', sku: 'DEMO-LAP-01', hsn: '8471', catId: catElectronics.id, cost: 38000, sell: 46500, tax: 18, stock: 18, min: 4 },
    { name: 'Wireless Mouse', sku: 'DEMO-MOU-02', hsn: '8471', catId: catAccessories.id, cost: 420, sell: 750, tax: 18, stock: 45, min: 10 },
    { name: 'Keyboard', sku: 'DEMO-KEY-03', hsn: '8471', catId: catAccessories.id, cost: 680, sell: 1150, tax: 18, stock: 30, min: 8 },
    { name: 'Monitor', sku: 'DEMO-MON-04', hsn: '8528', catId: catElectronics.id, cost: 8500, sell: 11800, tax: 18, stock: 14, min: 4 },
    { name: 'HDMI Cable', sku: 'DEMO-HDM-05', hsn: '8544', catId: catAccessories.id, cost: 140, sell: 299, tax: 18, stock: 6, min: 12 },
    { name: 'USB Drive', sku: 'DEMO-USB-06', hsn: '8523', catId: catAccessories.id, cost: 280, sell: 499, tax: 18, stock: 40, min: 10 },
    { name: 'Printer', sku: 'DEMO-PRT-07', hsn: '8443', catId: catOffice.id, cost: 9200, sell: 12900, tax: 18, stock: 3, min: 5 },
    { name: 'Router', sku: 'DEMO-RTR-08', hsn: '8517', catId: catNetworking.id, cost: 1350, sell: 2150, tax: 18, stock: 22, min: 6 },
  ];

  const createdProducts = [];
  for (const p of productDefs) {
    const prod = await productService.createProduct(org.id, ownerAuth.userId, {
      name: p.name,
      sku: p.sku,
      hsnSac: p.hsn,
      categoryId: p.catId,
      unitId: pcsUnit.id,
      purchasePrice: p.cost,
      sellingPrice: p.sell,
      taxRate: p.tax,
      openingStock: p.stock,
      minStockLevel: p.min,
      warehouseId: mainWh.id,
    });
    createdProducts.push(prod);
  }

  // Transfer some accessories & routers to Store Branch so multi-warehouse reports look realistic
  const stockTransfer = await transferService.createTransfer(org.id, ownerAuth.userId, {
    fromWarehouseId: mainWh.id,
    toWarehouseId: branchWh.id,
    dispatchImmediately: true,
    notes: 'Initial Store Branch replenishment',
    items: [
      { productId: createdProducts[1].id, quantity: 10 },
      { productId: createdProducts[7].id, quantity: 5 },
    ],
  });
  await transferService.receiveTransfer(org.id, ownerAuth.userId, stockTransfer.id);

  const cust1 = await customerService.createCustomer(org.id, ownerAuth.userId, {
    name: 'Apex Enterprises',
    customerType: 'business',
    phone: '9880112233',
    state: 'Karnataka',
    creditLimit: 200000,
    paymentTerms: 'Net 15',
  });
  const cust2 = await customerService.createCustomer(org.id, ownerAuth.userId, {
    name: 'Metro Retail Co.',
    customerType: 'retail',
    phone: '9880445566',
    state: 'Karnataka',
    creditLimit: 75000,
    paymentTerms: 'Due on Receipt',
  });
  const cust3 = await customerService.createCustomer(org.id, ownerAuth.userId, {
    name: 'Bright Office Solutions',
    customerType: 'business',
    phone: '9880778899',
    state: 'Maharashtra',
    creditLimit: 150000,
    paymentTerms: 'Net 30',
  });

  const sup1 = await supplierService.createSupplier(org.id, ownerAuth.userId, {
    name: 'TechSource Distributors',
    contactPerson: 'Sandeep Rao',
    phone: '9900112233',
    state: 'Karnataka',
    creditLimit: 500000,
    paymentTerms: 'Net 30',
  });
  const sup2 = await supplierService.createSupplier(org.id, ownerAuth.userId, {
    name: 'Prime Hardware Wholesale',
    contactPerson: 'Kiran Desai',
    phone: '9900445566',
    state: 'Maharashtra',
    creditLimit: 300000,
    paymentTerms: 'Net 15',
  });

  // Purchase Order + GRN + Bill + Purchase Return
  const po1 = await poService.createPurchaseOrder(org.id, ownerAuth.userId, {
    supplierId: sup1.id,
    warehouseId: mainWh.id,
    notes: 'Demo hardware restock PO',
    items: [
      { productId: createdProducts[0].id, quantity: 4, unitCost: 38000, taxRate: 18 },
      { productId: createdProducts[3].id, quantity: 6, unitCost: 8500, taxRate: 18 },
    ],
  });
  await grnService.createGoodsReceipt(org.id, ownerAuth.userId, {
    supplierId: sup1.id,
    purchaseOrderId: po1.purchaseOrder.id,
    warehouseId: mainWh.id,
    createPurchaseBill: true,
    supplierInvoiceNumber: 'TS-9001',
    items: [
      { purchaseOrderItemId: po1.items[0].id, productId: createdProducts[0].id, receivedQuantity: 4, unitCost: 38000 },
      { purchaseOrderItemId: po1.items[1].id, productId: createdProducts[3].id, receivedQuantity: 6, unitCost: 8500 },
    ],
  });

  const directBill = await purchaseService.createPurchase(org.id, ownerAuth.userId, {
    supplierId: sup2.id,
    warehouseId: mainWh.id,
    supplierInvoiceNumber: 'PHW-204',
    receiveImmediately: true,
    items: [
      { productId: createdProducts[2].id, quantity: 10, unitCost: 680, taxRate: 18 },
      { productId: createdProducts[5].id, quantity: 15, unitCost: 280, taxRate: 18 },
    ],
  });

  await paymentService.createPayment(org.id, ownerAuth.userId, {
    partyType: 'supplier',
    supplierId: sup2.id,
    purchaseId: directBill.purchase.id,
    amount: 5000,
    paymentMethod: 'bank_transfer',
    referenceNumber: 'NEFT-DEMO-01',
    idempotencyKey: 'demo-sup-pay-1',
  });

  if (directBill.items[0]) {
    await purchaseReturnService.createPurchaseReturn(org.id, ownerAuth.userId, {
      purchaseId: directBill.purchase.id,
      warehouseId: mainWh.id,
      reason: 'Demo transit packaging check',
      items: [{ purchaseItemId: directBill.items[0].id, quantity: 1 }],
    });
  }

  // Quotation -> Sales Order -> Finalized Invoice + Direct Invoices + Return + Payment
  const quote1 = await quotationService.createQuotation(org.id, ownerAuth.userId, {
    customerId: cust3.id,
    notes: 'Office hardware quote',
    items: [
      { productId: createdProducts[0].id, quantity: 2, unitPrice: 46500, taxRate: 18 },
      { productId: createdProducts[7].id, quantity: 3, unitPrice: 2150, taxRate: 18 },
    ],
  });
  const so1 = await quotationService.convertToSalesOrder(org.id, ownerAuth.userId, quote1.quotation.id);
  const soDetail = await salesOrderService.getSalesOrderById(org.id, so1.id);
  const invFromSo = await salesOrderService.convertToInvoice(org.id, ownerAuth.userId, so1.id, {
    finalizeImmediately: true,
    items: [{ orderItemId: soDetail.items[0].id, quantity: 1 }],
  });

  const invPaid = await salesService.createInvoice(org.id, ownerAuth.userId, {
    customerId: cust1.id,
    warehouseId: mainWh.id,
    finalizeImmediately: true,
    items: [
      { productId: createdProducts[1].id, quantity: 5, unitPrice: 750, taxRate: 18 },
      { productId: createdProducts[2].id, quantity: 4, unitPrice: 1150, taxRate: 18 },
    ],
  });

  await paymentService.createPayment(org.id, ownerAuth.userId, {
    partyType: 'customer',
    customerId: cust1.id,
    salesInvoiceId: invPaid.invoice.id,
    amount: Number(invPaid.invoice.grandTotal),
    paymentMethod: 'upi',
    referenceNumber: 'UPI-DEMO-101',
    idempotencyKey: 'demo-cust-pay-1',
  });

  await salesService.createInvoice(org.id, ownerAuth.userId, {
    customerId: cust2.id,
    warehouseId: branchWh.id,
    finalizeImmediately: false,
    items: [{ productId: createdProducts[7].id, quantity: 2, unitPrice: 2150, taxRate: 18 }],
  });

  const firstInvItem = invFromSo.items[0] as { id?: string } | undefined;
  if (firstInvItem?.id) {
    await salesReturnService.createSalesReturn(org.id, ownerAuth.userId, {
      salesInvoiceId: invFromSo.invoice.id,
      warehouseId: mainWh.id,
      reason: 'Demo exchange adjustment',
      items: [{ salesInvoiceItemId: firstInvItem.id, quantity: 1, condition: 'saleable' }],
    });
  }

  // Expenses
  const expCats = await expenseService.listCategories(org.id);
  if (expCats[0]) {
    await expenseService.createExpense(org.id, ownerAuth.userId, {
      categoryId: expCats[0].id,
      expenseDate: todayIsoDate(),
      vendorName: 'Peenya Industrial Estates',
      title: 'Warehouse Monthly Rent',
      amount: 18500,
      paymentMethod: 'bank_transfer',
      status: 'paid',
    });
  }
  if (expCats[1]) {
    await expenseService.createExpense(org.id, ownerAuth.userId, {
      categoryId: expCats[1].id,
      expenseDate: todayIsoDate(),
      vendorName: 'BESCOM',
      title: 'Store Electricity Utility',
      amount: 3200,
      paymentMethod: 'upi',
      status: 'paid',
    });
  }

  logger.info({ organizationId: org.id }, 'Removable demo dataset seeded cleanly');
  return {
    alreadySeeded: false,
    organizationId: org.id,
    organizationName: org.name,
    accounts: DEMO_ACCOUNTS.map((a) => ({ email: a.email, roleCode: a.roleCode })),
    counts: {
      products: createdProducts.length,
      invoices: 3,
      purchases: 2,
      customers: 3,
      suppliers: 2,
    },
  };
}

export async function cleanDemoData(
  dbProvider: DatabaseProvider,
  authProvider?: AuthProvider,
): Promise<{
  removedOrganizations: number;
  removedDemoUsers: number;
}> {
  const demoOrgs = await dbProvider.db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.isDemo, true));

  if (demoOrgs.length === 0) {
    return { removedOrganizations: 0, removedDemoUsers: 0 };
  }

  const demoOrgIds = demoOrgs.map((o) => o.id);

  // Identify candidate users belonging ONLY to demo organizations (never touch real user accounts)
  const memberRows = await dbProvider.db
    .select({ userId: organizationMemberships.userId })
    .from(organizationMemberships)
    .where(inArray(organizationMemberships.organizationId, demoOrgIds));
  const candidateUserIds = Array.from(new Set(memberRows.map((m) => m.userId)));

  const removableUserIds: string[] = [];
  for (const uid of candidateUserIds) {
    const otherOrgsRes = await dbProvider.db.execute(sql`
      SELECT COUNT(*)::int AS cnt
      FROM organization_memberships om
      JOIN organizations o ON o.id = om.organization_id
      WHERE om.user_id = ${uid}
        AND o.is_demo = FALSE
    `);
    const otherCount = Number((otherOrgsRes.rows[0] as { cnt?: number } | undefined)?.cnt ?? 0);
    if (otherCount === 0) {
      removableUserIds.push(uid);
    }
  }

  const providerIdsToDelete: string[] = [];
  if (removableUserIds.length > 0) {
    const idents = await dbProvider.db
      .select({ providerUserId: authIdentities.providerUserId })
      .from(authIdentities)
      .where(inArray(authIdentities.userId, removableUserIds));
    for (const row of idents) {
      providerIdsToDelete.push(row.providerUserId);
    }
  }

  // Delete child rows in FK-safe dependency order scoped strictly to demoOrgIds
  await dbProvider.transaction(async (tx) => {
    for (const orgId of demoOrgIds) {
      await tx.execute(sql`DELETE FROM approval_requests WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM notifications WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM audit_logs WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM idempotency_keys WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM stock_count_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM stock_counts WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM stock_transfer_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM stock_transfers WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM credit_notes WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM sales_return_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM sales_returns WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM debit_notes WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM purchase_return_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM purchase_returns WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM payment_allocations WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM payments WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM sales_invoice_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM sales_invoices WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM sales_order_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM sales_orders WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM quotation_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM quotations WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM purchase_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM purchases WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM goods_receipt_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM goods_receipts WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM purchase_order_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM purchase_orders WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM customer_price_list_items WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM customer_price_lists WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM expenses WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM expense_categories WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM stock_movements WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM stock_balances WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM product_batches WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM product_variants WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM products WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM product_categories WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM units WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM warehouses WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM customers WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM suppliers WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM invoice_number_sequences WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM invoice_settings WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM organization_settings WHERE organization_id = ${orgId}`);
      await tx.execute(sql`
        DELETE FROM membership_roles
        WHERE membership_id IN (SELECT id FROM organization_memberships WHERE organization_id = ${orgId})
      `);
      await tx.execute(sql`
        DELETE FROM role_permissions
        WHERE role_id IN (SELECT id FROM roles WHERE organization_id = ${orgId})
      `);
      await tx.execute(sql`DELETE FROM organization_memberships WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM roles WHERE organization_id = ${orgId}`);
      await tx.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
    }

    if (removableUserIds.length > 0) {
      await tx.delete(users).where(inArray(users.id, removableUserIds));
    }
  });

  if (authProvider?.deleteUserByProviderId) {
    for (const puid of providerIdsToDelete) {
      await authProvider.deleteUserByProviderId(puid);
    }
  }

  logger.info(
    { removedOrganizations: demoOrgIds.length, removedDemoUsers: removableUserIds.length },
    'Demo dataset cleaned up cleanly',
  );

  return {
    removedOrganizations: demoOrgIds.length,
    removedDemoUsers: removableUserIds.length,
  };
}
