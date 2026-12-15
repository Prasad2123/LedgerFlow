import { getTableColumns, getTableName } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '../database/schema.js';
import { realtimeBus, type RealtimeEventPayload } from '../lib/realtimeBus.js';
import { createTestContext } from './testHelpers.js';

describe('LedgerFlow Phase 2 Operations Integration Suite', () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let agent: ReturnType<typeof request.agent>;
  let orgId: string;
  let unitId: string;
  let defaultWhId: string;
  let secondWhId: string;
  let productId: string;
  let customerId: string;
  let supplierId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    agent = request.agent(ctx.app);

    const reg = await agent.post('/api/v1/auth/register').send({
      email: 'phase2owner@ledgerflow.test',
      password: 'Password123!',
      fullName: 'Phase Two Owner',
    });
    expect(reg.status).toBe(201);

    const onboard = await agent.post('/api/v1/auth/onboarding/complete').send({
      ownerFullName: 'Phase Two Owner',
      businessName: 'Phase Two Enterprises',
      businessType: 'wholesale',
      addressLine1: '100 Industrial Estate',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560001',
      country: 'India',
      gstRegistered: true,
      gstin: '29ABCDE1234F1Z5',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      financialYearStartMonth: 4,
      invoicePrefix: 'P2',
    });
    expect(onboard.status).toBe(201);
    orgId = onboard.body.data.organization.id;

    const unitRes = await agent.get('/api/v1/units');
    expect(unitRes.status).toBe(200);
    unitId = unitRes.body.data[0].id;

    const whRes = await agent.get('/api/v1/warehouses');
    expect(whRes.status).toBe(200);
    defaultWhId = whRes.body.data[0].id;
  }, 30000);

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('1. Verifies every Drizzle schema table and column matches PostgreSQL migrations', async () => {
    const db = (ctx.dbProvider as unknown as { client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<{ column_name: string }> }> } }).client;
    for (const value of Object.values(schema)) {
      if (!value || typeof value !== 'object') continue;
      let tableName: string;
      try {
        tableName = getTableName(value as never);
      } catch {
        continue;
      }
      const cols = getTableColumns(value as never);
      const res = await db.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
        [tableName],
      );
      const dbCols = new Set(res.rows.map((r) => r.column_name));
      for (const col of Object.values(cols)) {
        const sqlName = (col as { name: string }).name;
        expect(dbCols.has(sqlName), `Missing column ${tableName}.${sqlName} in migrated DB`).toBe(true);
      }
    }
  });

  it('2. Supports user theme preferences, warehouses, multi-warehouse transfers, and in-transit cancellation rollback', async () => {
    const prefBefore = await agent.get('/api/v1/organizations/preferences');
    expect(prefBefore.status).toBe(200);
    expect(prefBefore.body.data.theme).toBe('light');

    const prefSet = await agent.put('/api/v1/organizations/preferences').send({ theme: 'dark' });
    expect(prefSet.status).toBe(200);
    expect(prefSet.body.data.theme).toBe('dark');

    const whCreate = await agent.post('/api/v1/warehouses').send({
      name: 'North Hub',
      code: 'NORTH',
      address: 'NH-44 Depot',
    });
    expect(whCreate.status).toBe(201);
    secondWhId = whCreate.body.data.id;

    const prodRes = await agent.post('/api/v1/products').send({
      name: 'Industrial Valve',
      sku: 'VALVE-100',
      barcode: '8901234567893',
      hsnSac: '8481',
      unitId,
      purchasePrice: 500,
      sellingPrice: 800,
      taxRate: 18,
      openingStock: 20,
      minStockLevel: 5,
      trackBatches: true,
    });
    expect(prodRes.status).toBe(201);
    productId = prodRes.body.data.id;

    // Barcode lookup
    const lookupRes = await agent.get('/api/v1/products/lookup?code=8901234567893');
    expect(lookupRes.status).toBe(200);
    expect(lookupRes.body.data.productId).toBe(productId);

    // Create transfer of 8 units from Main -> North Hub and dispatch immediately
    const trfRes = await agent.post('/api/v1/transfers').send({
      fromWarehouseId: defaultWhId,
      toWarehouseId: secondWhId,
      dispatchImmediately: true,
      items: [{ productId, quantity: 8 }],
    });
    expect(trfRes.status).toBe(201);
    expect(trfRes.body.data.status).toBe('in_transit');

    const wh2During = await agent.get(`/api/v1/warehouses/${secondWhId}/stock`);
    expect(Number(wh2During.body.data.stock.items[0].inTransitQuantity)).toBe(8);
    expect(Number(wh2During.body.data.stock.items[0].quantity)).toBe(0);

    // Receive transfer
    const recvRes = await agent.post(`/api/v1/transfers/${trfRes.body.data.id}/receive`).send({});
    expect(recvRes.status).toBe(200);
    expect(recvRes.body.data.status).toBe('received');

    const wh2After = await agent.get(`/api/v1/warehouses/${secondWhId}/stock`);
    expect(Number(wh2After.body.data.stock.items[0].inTransitQuantity)).toBe(0);
    expect(Number(wh2After.body.data.stock.items[0].quantity)).toBe(8);

    // Dispatch 2 more and cancel mid-transit -> restores source stock
    const trfCancelCreate = await agent.post('/api/v1/transfers').send({
      fromWarehouseId: defaultWhId,
      toWarehouseId: secondWhId,
      dispatchImmediately: true,
      items: [{ productId, quantity: 2 }],
    });
    expect(trfCancelCreate.status).toBe(201);

    const trfCancel = await agent.post(`/api/v1/transfers/${trfCancelCreate.body.data.id}/cancel`).send({});
    expect(trfCancel.status).toBe(200);
    expect(trfCancel.body.data.status).toBe('cancelled');

    const wh1Final = await agent.get(`/api/v1/warehouses/${defaultWhId}/stock`);
    expect(Number(wh1Final.body.data.stock.items[0].quantity)).toBe(12);
  });

  it('3. Handles product variants, batches, expired sale blocking, and stock count approval reconciliation', async () => {
    const varRes = await agent.post(`/api/v1/products/${productId}/variants`).send({
      variantName: '2-inch Brass',
      sku: 'VALVE-100-2IN',
      attributes: { size: '2 inch', material: 'Brass' },
      purchasePrice: 550,
      sellingPrice: 900,
      openingStock: 5,
    });
    expect(varRes.status).toBe(201);

    // Create an expired batch and ensure selling from it is blocked
    const expBatchRes = await agent.post('/api/v1/inventory/batches').send({
      productId,
      warehouseId: defaultWhId,
      batchNumber: 'EXP-2020-01',
      expiryDate: '2020-01-15',
      costPrice: 500,
      quantity: 3,
    });
    expect(expBatchRes.status).toBe(201);

    const custRes = await agent.post('/api/v1/customers').send({
      name: 'Apex Builders',
      phone: '9880011223',
      state: 'Karnataka',
      creditLimit: 50000,
    });
    expect(custRes.status).toBe(201);
    customerId = custRes.body.data.id;

    const blockedSale = await agent.post('/api/v1/sales/invoices').send({
      customerId,
      finalizeImmediately: true,
      items: [
        {
          productId,
          batchId: expBatchRes.body.data.id,
          quantity: 1,
        },
      ],
    });
    expect(blockedSale.status).toBe(409);

    // Stock Count Session on secondWh (currently 8 units of VALVE-100) -> count as 10 -> submit -> approve via Approvals Queue
    const cntCreate = await agent.post('/api/v1/stock-counts').send({
      warehouseId: secondWhId,
      notes: 'Cycle count North Hub',
      productIds: [productId],
    });
    expect(cntCreate.status).toBe(201);
    const countSession = cntCreate.body.data;
    expect(Number(countSession.items[0].expectedQuantity)).toBe(8);

    const cntUpdate = await agent.put(`/api/v1/stock-counts/${countSession.id}/items`).send({
      entries: [{ itemId: countSession.items[0].id, countedQuantity: 10, remarks: 'Found 2 extra' }],
    });
    expect(cntUpdate.status).toBe(200);
    expect(Number(cntUpdate.body.data.items[0].varianceQuantity)).toBe(2);

    const cntSubmit = await agent.post(`/api/v1/stock-counts/${countSession.id}/submit`).send({});
    expect(cntSubmit.status).toBe(200);
    expect(cntSubmit.body.data.status).toBe('submitted');

    const approvalsList = await agent.get('/api/v1/approvals?status=pending');
    expect(approvalsList.status).toBe(200);
    const countApproval = approvalsList.body.data.items.find((a: { entityId: string }) => a.entityId === countSession.id);
    expect(countApproval).toBeTruthy();

    const approveRes = await agent.post(`/api/v1/approvals/${countApproval.id}/approve`).send({
      reviewNotes: 'Approved after physical re-check',
    });
    expect(approveRes.status).toBe(200);

    const wh2Check = await agent.get(`/api/v1/warehouses/${secondWhId}/stock`);
    expect(Number(wh2Check.body.data.stock.items[0].quantity)).toBe(10);
  });

  it('4. Executes Quotation -> Sales Order -> Partial Invoice -> Sales Return -> Credit Note', async () => {
    const qtnRes = await agent.post('/api/v1/quotations').send({
      customerId,
      items: [{ productId, quantity: 4, unitPrice: 800, taxRate: 18 }],
    });
    expect(qtnRes.status).toBe(201);
    const qtnId = qtnRes.body.data.quotation.id;

    const dupRes = await agent.post(`/api/v1/quotations/${qtnId}/duplicate`).send({});
    expect(dupRes.status).toBe(201);
    expect(dupRes.body.data.quotation.id).not.toBe(qtnId);

    const soConvert = await agent.post(`/api/v1/quotations/${qtnId}/convert-to-order`).send({});
    expect(soConvert.status).toBe(201);
    const soId = soConvert.body.data.id;

    // Duplicate conversion rejected
    const dupConvert = await agent.post(`/api/v1/quotations/${qtnId}/convert-to-invoice`).send({});
    expect(dupConvert.status).toBe(409);

    // Fulfill 3 of 4 units from Sales Order to Finalized Invoice
    const soDetail = await agent.get(`/api/v1/sales-orders/${soId}`);
    const soItemId = soDetail.body.data.items[0].id;

    const partialInv = await agent.post(`/api/v1/sales-orders/${soId}/convert-to-invoice`).send({
      finalizeImmediately: true,
      items: [{ orderItemId: soItemId, quantity: 3 }],
    });
    expect(partialInv.status).toBe(201);
    const invId = partialInv.body.data.invoice.id;
    const invItemId = partialInv.body.data.items[0].id;

    const soAfterPartial = await agent.get(`/api/v1/sales-orders/${soId}`);
    expect(soAfterPartial.body.data.order.status).toBe('partially_fulfilled');

    // Return 1 saleable unit -> issues Credit Note + restores 1 unit
    const srRes = await agent.post('/api/v1/sales-returns').send({
      salesInvoiceId: invId,
      reason: 'Customer ordered wrong size',
      items: [{ salesInvoiceItemId: invItemId, quantity: 1, condition: 'saleable' }],
    });
    expect(srRes.status).toBe(201);
    const creditNote = srRes.body.data.creditNote;
    expect(Number(creditNote.remainingAmount)).toBeGreaterThan(900);

    // Returning more than remaining (3 - 1 = 2) fails validation
    const invalidSr = await agent.post('/api/v1/sales-returns').send({
      salesInvoiceId: invId,
      reason: 'Over return',
      items: [{ salesInvoiceItemId: invItemId, quantity: 5, condition: 'saleable' }],
    });
    expect(invalidSr.status).toBe(400);

    // Apply credit note to the invoice
    const applyCn = await agent.post(`/api/v1/credit-notes/${creditNote.id}/apply`).send({
      salesInvoiceId: invId,
      amount: Number(creditNote.remainingAmount),
    });
    expect(applyCn.status).toBe(200);
    expect(applyCn.body.data.creditNote.status).toBe('applied');
  });

  it('5. Executes PO -> Partial GRN (weighted avg cost + damaged excluded) -> Bill -> Purchase Return & Debit Note', async () => {
    const supRes = await agent.post('/api/v1/suppliers').send({
      name: 'Precision Metals Ltd',
      state: 'Karnataka',
      paymentTerms: 'Net 30',
    });
    expect(supRes.status).toBe(201);
    supplierId = supRes.body.data.id;

    const poRes = await agent.post('/api/v1/purchase-orders').send({
      supplierId,
      warehouseId: defaultWhId,
      items: [{ productId, quantity: 10, unitCost: 600, taxRate: 18 }],
    });
    expect(poRes.status).toBe(201);
    const poId = poRes.body.data.purchaseOrder.id;
    const poItemId = poRes.body.data.items[0].id;

    // Receive 5 good + 1 damaged & generate Purchase Bill automatically
    const grnRes = await agent.post('/api/v1/goods-receipts').send({
      supplierId,
      purchaseOrderId: poId,
      warehouseId: defaultWhId,
      createPurchaseBill: true,
      supplierInvoiceNumber: 'PM-BILL-01',
      items: [
        {
          purchaseOrderItemId: poItemId,
          productId,
          receivedQuantity: 5,
          damagedQuantity: 1,
          unitCost: 600,
          batchNumber: 'BATCH-2026-A',
          expiryDate: '2028-12-31',
        },
      ],
    });
    expect(grnRes.status).toBe(201);
    const billId = grnRes.body.data.linkedBill.id;

    const poAfter = await agent.get(`/api/v1/purchase-orders/${poId}`);
    expect(poAfter.body.data.purchaseOrder.status).toBe('partially_received');

    // Return 1 unit from Bill -> creates Debit Note
    const billDetail = await agent.get(`/api/v1/purchases/${billId}`);
    const billItemId = billDetail.body.data.items[0].id;

    const prRes = await agent.post('/api/v1/purchase-returns').send({
      purchaseId: billId,
      reason: 'Transit defect',
      items: [{ purchaseItemId: billItemId, quantity: 1 }],
    });
    expect(prRes.status).toBe(201);
    const dn = prRes.body.data.debitNote;

    const applyDn = await agent.post(`/api/v1/debit-notes/${dn.id}/apply`).send({
      purchaseId: billId,
      amount: Number(dn.remainingAmount),
    });
    expect(applyDn.status).toBe(200);
    expect(applyDn.body.data.debitNote.status).toBe('applied');
  });

  it('6. Supports Expenses, Notifications, CSV Import Preview+Commit, Ageing, Dashboard & Phase 2 Reports', async () => {
    const catRes = await agent.get('/api/v1/expenses/categories');
    expect(catRes.status).toBe(200);
    expect(catRes.body.data.length).toBeGreaterThan(0);

    const expRes = await agent.post('/api/v1/expenses').send({
      categoryId: catRes.body.data[0].id,
      title: 'Warehouse Electricity Bill',
      vendorName: 'BESCOM',
      amount: 1200,
      paymentMethod: 'bank_transfer',
    });
    expect(expRes.status).toBe(201);

    // Refresh & list notifications
    const notifRefresh = await agent.post('/api/v1/notifications/refresh').send({});
    expect(notifRefresh.status).toBe(200);
    const notifList = await agent.get('/api/v1/notifications');
    expect(notifList.status).toBe(200);

    // CSV Import Preview + Commit
    const csvText = [
      'name,sku,unit,purchase_price,selling_price,tax_rate,opening_stock',
      'Steel Gasket,GSK-001,PCS,50,90,18,25',
      'Bad Product,,PCS,10,20,5,0',
    ].join('\n');

    const prevRes = await agent.post('/api/v1/imports/preview').send({
      entityType: 'products',
      csvText,
    });
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.data.validCount).toBe(1);
    expect(prevRes.body.data.errorCount).toBe(1);

    const commitRes = await agent.post('/api/v1/imports/commit').send({
      entityType: 'products',
      csvText,
    });
    expect(commitRes.status).toBe(201);
    expect(commitRes.body.data.importedCount).toBe(1);

    // Ageing, Dashboard Search & Reports
    const [recAge, payAge, dashSum, dashCharts, dashSearch, taxRep, pnlRep, whRep, deadRep] =
      await Promise.all([
        agent.get('/api/v1/customers/ageing'),
        agent.get('/api/v1/suppliers/ageing'),
        agent.get('/api/v1/dashboard/summary?preset=this_month'),
        agent.get('/api/v1/dashboard/sales-chart?preset=last_30_days'),
        agent.get('/api/v1/dashboard/search?q=VALVE'),
        agent.get('/api/v1/reports/tax-summary'),
        agent.get('/api/v1/reports/profit-loss'),
        agent.get('/api/v1/reports/warehouse-stock'),
        agent.get('/api/v1/reports/dead-stock?days=60'),
      ]);

    expect(recAge.status).toBe(200);
    expect(payAge.status).toBe(200);
    expect(dashSum.status).toBe(200);
    expect(Number(dashSum.body.data.rangeExpenses)).toBe(1200);
    expect(dashCharts.status).toBe(200);
    expect(dashSearch.status).toBe(200);
    expect(dashSearch.body.data.products.length).toBeGreaterThan(0);
    expect(taxRep.status).toBe(200);
    expect(pnlRep.status).toBe(200);
    expect(whRep.status).toBe(200);
    expect(deadRep.status).toBe(200);

    // Optional sellingPrice & preferredSupplierId support
    const flexProdRes = await agent.post('/api/v1/products').send({
      name: 'Flexible Rate Cable',
      sku: 'FLEX-CABLE-01',
      unitId,
      preferredSupplierId: supplierId,
      purchasePrice: 120,
      sellingPrice: '',
      taxRate: 18,
      openingStock: 10,
    });
    expect(flexProdRes.status).toBe(201);
    expect(flexProdRes.body.data.sellingPrice).toBeNull();
    expect(flexProdRes.body.data.preferredSupplierId).toBe(supplierId);

    const flexInvRes = await agent.post('/api/v1/sales/invoices').send({
      finalizeImmediately: true,
      items: [{ productId: flexProdRes.body.data.id, quantity: 2, unitPrice: 175 }],
    });
    expect(flexInvRes.status).toBe(201);
    expect(Number(flexInvRes.body.data.invoice.grandTotal)).toBeGreaterThan(350);

    const valAfterFlex = await agent.get('/api/v1/reports/stock');
    expect(valAfterFlex.status).toBe(200);
    expect(Number.isNaN(Number(valAfterFlex.body.data.summary.totalRetailValue))).toBe(false);

    const whAfterFlex = await agent.get('/api/v1/reports/warehouse-stock');
    expect(whAfterFlex.status).toBe(200);
    expect(Array.isArray(whAfterFlex.body.data)).toBe(true);

    // Prevent unused variable lint warning
    expect(orgId).toBeTruthy();
  });

  it('supports many-to-many multiple businesses & shared inventories under one owner with atomic stock deduction and cross-tenant isolation', async () => {
    const biz2Res = await agent.post('/api/v1/organizations/businesses').send({
      ownerFullName: 'Phase Two Owner',
      businessName: 'Phase Two Retail Branch',
      businessType: 'retail',
      addressLine1: '22 Market Street',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560002',
      country: 'India',
      gstRegistered: true,
      gstin: '29FGHIJ5678K1Z2',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      financialYearStartMonth: 4,
      invoicePrefix: 'P2R',
      sharedInventoryIds: [defaultWhId],
    });
    expect(biz2Res.status).toBe(201);
    const biz2Id = biz2Res.body.data.organization.id as string;
    expect(biz2Id).not.toBe(orgId);

    const poolRes = await agent.get('/api/v1/warehouses/owner-pool').set('X-Business-Id', orgId);
    expect(poolRes.status).toBe(200);
    expect(poolRes.body.data.businesses.length).toBeGreaterThanOrEqual(2);
    const sharedWh = poolRes.body.data.inventories.find((i: { id: string }) => i.id === defaultWhId);
    expect(sharedWh).toBeTruthy();
    expect(sharedWh.links.some((l: { businessId: string }) => l.businessId === biz2Id)).toBe(true);

    // Business 2 lists warehouses and sees shared Business 1 inventory
    const biz2WhRes = await agent.get('/api/v1/warehouses').set('X-Business-Id', biz2Id);
    expect(biz2WhRes.status).toBe(200);
    const linkedWh = biz2WhRes.body.data.find((w: { id: string }) => w.id === defaultWhId);
    expect(linkedWh).toBeTruthy();
    expect(linkedWh.isShared).toBe(true);

    // Business 2 sees shared product from defaultWhId and creates its own customer
    const biz2Prods = await agent.get('/api/v1/products?limit=25').set('X-Business-Id', biz2Id);
    expect(biz2Prods.status).toBe(200);
    const sharedFlex = biz2Prods.body.data.items.find(
      (p: { sku: string }) => p.sku === 'FLEX-CABLE-01',
    );
    expect(sharedFlex).toBeTruthy();
    const stockBeforeBiz2Sale = Number(sharedFlex.currentStock);

    const biz2Cust = await agent
      .post('/api/v1/customers')
      .set('X-Business-Id', biz2Id)
      .send({ name: 'Retail Walk-In Corp', phone: '9988776655', state: 'Karnataka' });
    expect(biz2Cust.status).toBe(201);

    // Business 2 sells 2 units from Business 1's shared warehouse (defaultWhId)
    const biz2Inv = await agent
      .post('/api/v1/sales/invoices')
      .set('X-Business-Id', biz2Id)
      .send({
        customerId: biz2Cust.body.data.id,
        warehouseId: defaultWhId,
        finalizeImmediately: true,
        items: [{ productId: sharedFlex.id, quantity: 2, unitPrice: 185 }],
      });
    expect(biz2Inv.status).toBe(201);
    const biz2InvNum = biz2Inv.body.data.invoice.invoiceNumber as string;
    expect(biz2InvNum.startsWith('P2R')).toBe(true);

    // Stock inside Business 1 atomically decreased by 2, while invoices stay isolated per Business
    const biz1ProdDetail = await agent
      .get(`/api/v1/products/${sharedFlex.id}`)
      .set('X-Business-Id', orgId);
    expect(biz1ProdDetail.status).toBe(200);
    expect(Number(biz1ProdDetail.body.data.currentStock)).toBe(stockBeforeBiz2Sale - 2);

    const biz1Invs = await agent
      .get('/api/v1/sales/invoices?limit=50')
      .set('X-Business-Id', orgId);
    expect(biz1Invs.status).toBe(200);
    expect(
      biz1Invs.body.data.items.some((inv: { invoiceNumber: string }) => inv.invoiceNumber === biz2InvNum),
    ).toBe(false);

    // Unlink and re-link works for owner
    const unlinkRes = await agent
      .delete(`/api/v1/warehouses/${defaultWhId}/links/${biz2Id}`)
      .set('X-Business-Id', orgId);
    expect(unlinkRes.status).toBe(200);

    const relinkRes = await agent
      .post(`/api/v1/warehouses/${defaultWhId}/links`)
      .set('X-Business-Id', orgId)
      .send({ targetBusinessId: biz2Id, accessMode: 'sell_only', isDefault: false });
    expect(relinkRes.status).toBe(201);

    // Another independent owner must be forbidden (403) from linking Owner 1's warehouse
    const otherAgent = request.agent(ctx.app);
    await otherAgent.post('/api/v1/auth/register').send({
      email: 'otherowner@ledgerflow.test',
      password: 'Password123!',
      fullName: 'Other Owner',
    });
    const otherOnboard = await otherAgent.post('/api/v1/auth/onboarding/complete').send({
      ownerFullName: 'Other Owner',
      businessName: 'Independent Shop',
      businessType: 'retail',
      addressLine1: '1 Side Road',
      city: 'Pune',
      state: 'Maharashtra',
      pinCode: '411001',
      country: 'India',
      gstRegistered: false,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      financialYearStartMonth: 4,
      invoicePrefix: 'IND',
    });
    expect(otherOnboard.status).toBe(201);

    const crossLinkAttempt = await otherAgent.post(`/api/v1/warehouses/${defaultWhId}/links`).send({
      targetBusinessId: otherOnboard.body.data.organization.id,
      accessMode: 'read_write',
    });
    expect(crossLinkAttempt.status).toBe(403);

    // Tokenized Public Document Share Link + Privacy Projection (WhatsApp PDF Sharing)
    const shareRes = await agent
      .post('/api/v1/documents/share-link')
      .set('X-Business-Id', biz2Id)
      .send({ documentType: 'INVOICE', documentId: biz2Inv.body.data.invoice.id });
    expect(shareRes.status).toBe(201);
    expect(shareRes.body.data.shareUrl).toContain(`/share/${shareRes.body.data.token}`);
    expect(shareRes.body.data.expiresAt).toBeTruthy();

    // Unauthenticated public fetch returns customer-facing projection ONLY (no internal costs/org IDs)
    const publicAgent = request.agent(ctx.app);
    const pubDocRes = await publicAgent.get(`/api/v1/public/share/${shareRes.body.data.token}`);
    expect(pubDocRes.status).toBe(200);
    expect(pubDocRes.body.data.documentType).toBe('INVOICE');
    expect(pubDocRes.body.data.documentNumber).toBe(biz2InvNum);
    expect(pubDocRes.body.data.business.name).toBe('Phase Two Retail Branch');
    expect(pubDocRes.body.data.customer.name).toBe('Retail Walk-In Corp');
    expect(pubDocRes.body.data.items.length).toBe(1);
    expect(JSON.stringify(pubDocRes.body.data)).not.toContain('costPriceSnapshot');
    expect(JSON.stringify(pubDocRes.body.data)).not.toContain('costTotal');
    expect(JSON.stringify(pubDocRes.body.data)).not.toContain('internalRemarks');

    // Cross-tenant user cannot generate a share link for another org's invoice
    const crossShareRes = await otherAgent
      .post('/api/v1/documents/share-link')
      .send({ documentType: 'INVOICE', documentId: biz2Inv.body.data.invoice.id });
    expect(crossShareRes.status).toBe(404);

    // Invalid public token returns 404
    const missingShareRes = await publicAgent.get('/api/v1/public/share/nonexistent-token-abc');
    expect(missingShareRes.status).toBe(404);

    // Real-Time Sync Hub: strictly tenant-isolated mutation emissions + SSE endpoint auth
    const org1Events: RealtimeEventPayload[] = [];
    const org2Events: RealtimeEventPayload[] = [];
    const unsub1 = realtimeBus.subscribe(orgId, (ev) => org1Events.push(ev));
    const unsub2 = realtimeBus.subscribe(biz2Id, (ev) => org2Events.push(ev));

    try {
      const catSyncRes = await agent
        .post('/api/v1/categories')
        .set('X-Business-Id', orgId)
        .send({ name: 'Realtime Sync Fittings' });
      expect(catSyncRes.status).toBe(201);
      expect(org1Events.some((e) => e.entity === 'categories' && e.action === 'created' && e.businessId === orgId)).toBe(true);
      expect(org2Events.length).toBe(0);
    } finally {
      unsub1();
      unsub2();
    }

    const sseUnauthRes = await publicAgent.get('/api/v1/realtime/events');
    expect(sseUnauthRes.status).toBe(401);
  }, 30000);
});
