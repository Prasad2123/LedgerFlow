import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext } from './testHelpers.js';

describe('Multi-Tenant Inventory & Billing Integration Suite', () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let agentA: ReturnType<typeof request.agent>;
  let agentB: ReturnType<typeof request.agent>;
  let orgAId: string;
  let orgBId: string;
  let orgAPcsUnitId: string;
  let orgBPcsUnitId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    agentA = request.agent(ctx.app);
    agentB = request.agent(ctx.app);
  }, 30000);

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('1. Rejects unauthenticated access to protected routes (401)', async () => {
    const res = await request(ctx.app).get('/api/v1/products');
    expect(res.status).toBe(401);
  });

  it('2. Registers users, rejects invalid login, restores session, and completes multi-tenant onboarding', async () => {
    const regA = await agentA.post('/api/v1/auth/register').send({
      email: 'ownerA@abcstore.in',
      password: 'Password123!',
      fullName: 'Arjun Sharma',
      phone: '9876543210',
    });
    expect(regA.status).toBe(201);

    const badLogin = await request(ctx.app).post('/api/v1/auth/login').send({
      email: 'ownerA@abcstore.in',
      password: 'WrongPassword!',
    });
    expect(badLogin.status).toBe(401);

    const meBefore = await agentA.get('/api/v1/auth/me');
    expect(meBefore.status).toBe(200);
    expect(meBefore.body.data.requiresOnboarding).toBe(true);

    const onboardA = await agentA.post('/api/v1/auth/onboarding/complete').send({
      ownerFullName: 'Arjun Sharma',
      ownerPhone: '9876543210',
      businessName: 'ABC General Store',
      businessType: 'retail',
      addressLine1: '12 MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560001',
      country: 'India',
      gstRegistered: true,
      gstin: '29ABCDE1234F1Z5',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      financialYearStartMonth: 4,
      invoicePrefix: 'ABC',
    });
    expect(onboardA.status).toBe(201);
    orgAId = onboardA.body.data.organization.id;

    // Register and onboard Business B
    await agentB.post('/api/v1/auth/register').send({
      email: 'ownerB@xyzelectronics.in',
      password: 'Password123!',
      fullName: 'Priya Nair',
    });
    const onboardB = await agentB.post('/api/v1/auth/onboarding/complete').send({
      ownerFullName: 'Priya Nair',
      businessName: 'XYZ Electronics',
      businessType: 'wholesale',
      addressLine1: '45 Anna Salai',
      city: 'Chennai',
      state: 'Tamil Nadu',
      pinCode: '600002',
      country: 'India',
      gstRegistered: false,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      financialYearStartMonth: 4,
      invoicePrefix: 'XYZ',
    });
    expect(onboardB.status).toBe(201);
    orgBId = onboardB.body.data.organization.id;

    const unitsA = await agentA.get('/api/v1/units');
    expect(unitsA.status).toBe(200);
    orgAPcsUnitId = unitsA.body.data.find((u: { shortName: string }) => u.shortName === 'PCS').id;

    const unitsB = await agentB.get('/api/v1/units');
    expect(unitsB.status).toBe(200);
    orgBPcsUnitId = unitsB.body.data.find((u: { shortName: string }) => u.shortName === 'PCS').id;
  });

  it('3. Enforces inventory rules: product creation, duplicate SKU, adjustments, and negative stock guard', async () => {
    const prodRes = await agentA.post('/api/v1/products').send({
      name: 'Basmati Rice 5KG',
      sku: 'RICE-5KG',
      unitId: orgAPcsUnitId,
      purchasePrice: 400,
      sellingPrice: 500,
      taxRate: 5,
      openingStock: 10,
      minStockLevel: 5,
    });
    expect(prodRes.status).toBe(201);
    const productAId = prodRes.body.data.id;

    // Duplicate SKU within Org A -> 409
    const dupRes = await agentA.post('/api/v1/products').send({
      name: 'Basmati Duplicate',
      sku: 'rice-5kg',
      unitId: orgAPcsUnitId,
      purchasePrice: 350,
      sellingPrice: 450,
      taxRate: 5,
    });
    expect(dupRes.status).toBe(409);

    // Same SKU in Org B -> Allowed!
    const prodBRes = await agentB.post('/api/v1/products').send({
      name: 'Rice in B',
      sku: 'RICE-5KG',
      unitId: orgBPcsUnitId,
      purchasePrice: 300,
      sellingPrice: 400,
      taxRate: 0,
      openingStock: 5,
    });
    expect(prodBRes.status).toBe(201);

    // Negative adjustment exceeding stock (10) -> 409
    const badAdj = await agentA.post('/api/v1/inventory/adjustments').send({
      productId: productAId,
      adjustmentType: 'negative',
      quantity: 15,
      remarks: 'Should fail',
    });
    expect(badAdj.status).toBe(409);

    // Positive adjustment +5 -> balance becomes 15
    const goodAdj = await agentA.post('/api/v1/inventory/adjustments').send({
      productId: productAId,
      adjustmentType: 'positive',
      quantity: 5,
      remarks: 'Count correction',
    });
    expect(goodAdj.status).toBe(201);
    expect(Number(goodAdj.body.data.newBalance)).toBe(15);

    const movements = await agentA.get(`/api/v1/inventory/movements?productId=${productAId}`);
    expect(movements.status).toBe(200);
    expect(movements.body.data.items.length).toBe(2);
  });

  it('4. Enforces strict tenant isolation and RBAC staff permissions', async () => {
    const listA = await agentA.get('/api/v1/products');
    const productAId = listA.body.data.items[0].id;

    const custA = await agentA.post('/api/v1/customers').send({
      name: 'Ravi Kumar',
      phone: '9988776655',
      state: 'Karnataka',
    });
    expect(custA.status).toBe(201);
    const customerAId = custA.body.data.id;

    // Org B cannot access Org A product or customer
    const crossProd = await agentB.get(`/api/v1/products/${productAId}`);
    expect(crossProd.status).toBe(404);

    const crossCust = await agentB.get(`/api/v1/customers/${customerAId}`);
    expect(crossCust.status).toBe(404);

    // Spoofing X-Organization-Id header to Org A as User B -> 403 Forbidden
    const spoofRes = await agentB
      .get('/api/v1/products')
      .set('X-Organization-Id', orgAId);
    expect(spoofRes.status).toBe(403);

    // Staff permission test: add Cashier to Org A
    const rolesRes = await agentA.get('/api/v1/organizations/roles');
    const cashierRoleId = rolesRes.body.data.roles.find(
      (r: { code: string }) => r.code === 'cashier',
    ).id;

    const addStaffRes = await agentA.post('/api/v1/organizations/staff').send({
      email: 'cashier@abcstore.in',
      fullName: 'Cashier User',
      roleId: cashierRoleId,
    });
    expect(addStaffRes.status).toBe(201);
    const cashierMembershipId = addStaffRes.body.data.id;

    const cashierAgent = request.agent(ctx.app);
    const loginCashier = await cashierAgent.post('/api/v1/auth/login').send({
      email: 'cashier@abcstore.in',
      password: 'TempPassword123!',
    });
    expect(loginCashier.status).toBe(200);

    // Cashier can view products & create invoices, CANNOT create products or update settings
    const cashierViewProd = await cashierAgent.get('/api/v1/products');
    expect(cashierViewProd.status).toBe(200);

    const cashierCreateProd = await cashierAgent.post('/api/v1/products').send({
      name: 'Unauthorized Product',
      sku: 'NOPE-1',
      unitId: orgAPcsUnitId,
      purchasePrice: 10,
      sellingPrice: 20,
      taxRate: 0,
    });
    expect(cashierCreateProd.status).toBe(403);

    const cashierSettings = await cashierAgent.put('/api/v1/organizations/current').send({
      name: 'Hacked Name',
    });
    expect(cashierSettings.status).toBe(403);

    // Deactivate cashier -> immediately loses access
    const deactRes = await agentA
      .put(`/api/v1/organizations/staff/${cashierMembershipId}`)
      .send({ isActive: false });
    expect(deactRes.status).toBe(200);

    const removedAccess = await cashierAgent.get('/api/v1/products');
    expect(removedAccess.status).toBe(403);
  });

  it('5. Executes Purchase -> Inventory -> Billing (GST, concurrency, partial payment, idempotency, cancel) -> Dashboard & Reports', async () => {
    const listA = await agentA.get('/api/v1/products');
    const product = listA.body.data.items[0];
    const custList = await agentA.get('/api/v1/customers');
    const customer = custList.body.data.items[0];

    const supRes = await agentA.post('/api/v1/suppliers').send({
      name: 'Karnataka Grain Suppliers',
      phone: '9112233445',
      state: 'Karnataka',
    });
    expect(supRes.status).toBe(201);
    const supplierId = supRes.body.data.id;

    // Draft purchase MUST NOT increase stock (still 15)
    const draftPur = await agentA.post('/api/v1/purchases').send({
      supplierId,
      items: [{ productId: product.id, quantity: 10, unitCost: 380, taxRate: 5 }],
      receiveImmediately: false,
    });
    expect(draftPur.status).toBe(201);
    const purchaseId = draftPur.body.data.purchase.id;

    const prodAfterDraftPur = await agentA.get(`/api/v1/products/${product.id}`);
    expect(Number(prodAfterDraftPur.body.data.currentStock)).toBe(15);

    // Receive purchase -> stock becomes 25, partial payment 2000 recorded
    const receiveRes = await agentA.post(`/api/v1/purchases/${purchaseId}/receive`).send({
      initialPayment: { amount: 2000, paymentMethod: 'bank_transfer', referenceNumber: 'UTR123' },
    });
    expect(receiveRes.status).toBe(200);
    expect(receiveRes.body.data.purchase.status).toBe('partially_paid');
    expect(Number(receiveRes.body.data.purchase.paidAmount)).toBe(2000);

    const prodAfterReceive = await agentA.get(`/api/v1/products/${product.id}`);
    expect(Number(prodAfterReceive.body.data.currentStock)).toBe(25);

    // Draft invoice MUST NOT decrease stock
    const draftInv = await agentA.post('/api/v1/sales/invoices').send({
      customerId: customer.id,
      items: [{ productId: product.id, quantity: 5, unitPrice: 500, discountPercent: 10, taxRate: 5 }],
      finalizeImmediately: false,
    });
    expect(draftInv.status).toBe(201);
    const draftInvId = draftInv.body.data.invoice.id;
    expect(Number(draftInv.body.data.invoice.cgstAmount)).toBeGreaterThan(0);
    expect(Number(draftInv.body.data.invoice.sgstAmount)).toBeGreaterThan(0);

    const prodAfterDraftInv = await agentA.get(`/api/v1/products/${product.id}`);
    expect(Number(prodAfterDraftInv.body.data.currentStock)).toBe(25);

    // Cannot finalize invoice with insufficient stock (requesting 100 when 25 available)
    const tooMuchInv = await agentA.post('/api/v1/sales/invoices').send({
      customerId: customer.id,
      items: [{ productId: product.id, quantity: 100 }],
      finalizeImmediately: true,
    });
    expect(tooMuchInv.status).toBe(409);

    // Finalize draft invoice with partial payment 1000 -> stock becomes 20
    const finalizedRes = await agentA.post(`/api/v1/sales/invoices/${draftInvId}/finalize`).send({
      initialPayment: { amount: 1000, paymentMethod: 'upi', referenceNumber: 'UPI999' },
    });
    expect(finalizedRes.status).toBe(200);
    expect(finalizedRes.body.data.invoice.status).toBe('partially_paid');
    expect(Number(finalizedRes.body.data.invoice.paidAmount)).toBe(1000);

    const prodAfterFinalize = await agentA.get(`/api/v1/products/${product.id}`);
    expect(Number(prodAfterFinalize.body.data.currentStock)).toBe(20);

    // Idempotent payment: same idempotencyKey twice only applies payment once!
    const idemKey = 'pay-idem-001';
    const pay1 = await agentA.post('/api/v1/payments').send({
      partyType: 'customer',
      salesInvoiceId: draftInvId,
      amount: 500,
      paymentMethod: 'cash',
      idempotencyKey: idemKey,
    });
    expect(pay1.status).toBe(201);

    const pay2 = await agentA.post('/api/v1/payments').send({
      partyType: 'customer',
      salesInvoiceId: draftInvId,
      amount: 500,
      paymentMethod: 'cash',
      idempotencyKey: idemKey,
    });
    expect(pay2.status).toBe(200);
    expect(pay2.body.deduplicated).toBe(true);

    const invCheck = await agentA.get(`/api/v1/sales/invoices/${draftInvId}`);
    expect(Number(invCheck.body.data.invoice.paidAmount)).toBe(1500);

    // Concurrent invoice creation generates unique sequential numbers
    const [conc1, conc2] = await Promise.all([
      agentA.post('/api/v1/sales/invoices').send({
        customerId: customer.id,
        items: [{ productId: product.id, quantity: 1 }],
        finalizeImmediately: true,
      }),
      agentA.post('/api/v1/sales/invoices').send({
        customerId: customer.id,
        items: [{ productId: product.id, quantity: 1 }],
        finalizeImmediately: true,
      }),
    ]);
    expect(conc1.status).toBe(201);
    expect(conc2.status).toBe(201);
    expect(conc1.body.data.invoice.invoiceNumber).not.toBe(conc2.body.data.invoice.invoiceNumber);

    // Cancel one concurrent invoice -> stock reverses back by +1 (from 18 to 19)
    const cancelRes = await agentA
      .post(`/api/v1/sales/invoices/${conc2.body.data.invoice.id}/cancel`)
      .send({ reason: 'Customer changed order' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('cancelled');

    const prodAfterCancel = await agentA.get(`/api/v1/products/${product.id}`);
    expect(Number(prodAfterCancel.body.data.currentStock)).toBe(19);

    // Dashboard summary reflects live DB numbers
    const dashSummary = await agentA.get('/api/v1/dashboard/summary');
    expect(dashSummary.status).toBe(200);
    expect(Number(dashSummary.body.data.todaySales)).toBeGreaterThan(0);
    expect(Number(dashSummary.body.data.todayPurchases)).toBeGreaterThan(0);
    expect(dashSummary.body.data.totalProducts).toBe(1);
    expect(dashSummary.body.data.totalCustomers).toBe(1);
    expect(dashSummary.body.data.totalSuppliers).toBe(1);

    // Reports reflect live DB numbers & CSV export works
    const salesRep = await agentA.get('/api/v1/reports/sales');
    expect(salesRep.status).toBe(200);
    expect(salesRep.body.data.items.length).toBe(2);
    expect(Number(salesRep.body.data.summary.estimatedGrossProfit)).toBeGreaterThan(0);

    const salesCsv = await agentA.get('/api/v1/reports/sales?format=csv');
    expect(salesCsv.status).toBe(200);
    expect(salesCsv.headers['content-type']).toContain('text/csv');

    // Business B still sees 0 sales and only its own 1 product
    const dashB = await agentB.get('/api/v1/dashboard/summary');
    expect(dashB.status).toBe(200);
    expect(Number(dashB.body.data.todaySales)).toBe(0);
    expect(dashB.body.data.totalProducts).toBe(1);
  });
});
