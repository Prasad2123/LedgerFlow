import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext } from './testHelpers.js';

describe('Employee Management, Temporary Password Reset & First-Login Enforcement', () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let ownerA: ReturnType<typeof request.agent>;
  let ownerB: ReturnType<typeof request.agent>;
  let orgAId: string;
  let orgBId: string;
  let rolesA: Array<{ id: string; code: string; name: string }>;
  let rolesB: Array<{ id: string; code: string; name: string }>;

  beforeAll(async () => {
    ctx = await createTestContext();
    ownerA = request.agent(ctx.app);
    ownerB = request.agent(ctx.app);

    await ownerA.post('/api/v1/auth/register').send({
      email: 'ownerA-emp@store.in',
      password: 'Password123!',
      fullName: 'Owner Alpha',
    });
    const onbA = await ownerA.post('/api/v1/auth/onboarding/complete').send({
      ownerFullName: 'Owner Alpha',
      businessName: 'Alpha Hardware',
      businessType: 'retail',
      addressLine1: '1 Main Rd',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560001',
      country: 'India',
    });
    orgAId = onbA.body.data.organization.id;

    await ownerB.post('/api/v1/auth/register').send({
      email: 'ownerB-emp@store.in',
      password: 'Password123!',
      fullName: 'Owner Beta',
    });
    const onbB = await ownerB.post('/api/v1/auth/onboarding/complete').send({
      ownerFullName: 'Owner Beta',
      businessName: 'Beta Depot',
      businessType: 'wholesale',
      addressLine1: '2 Cross Rd',
      city: 'Pune',
      state: 'Maharashtra',
      pinCode: '411001',
      country: 'India',
    });
    orgBId = onbB.body.data.organization.id;

    const rA = await ownerA.get('/api/v1/organizations/roles');
    rolesA = rA.body.data.roles;
    const rB = await ownerB.get('/api/v1/organizations/roles');
    rolesB = rB.body.data.roles;
  }, 30000);

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('1. Auto-generates independent sequential Employee IDs and enforces first-login password change', async () => {
    const stockRoleA = rolesA.find((r) => r.code === 'stock_manager')!;
    const cashierRoleA = rolesA.find((r) => r.code === 'cashier')!;
    const cashierRoleB = rolesB.find((r) => r.code === 'cashier')!;

    // Owner A adds Ravi Kumar with manual temporary password
    const addRavi = await ownerA.post('/api/v1/organizations/staff').send({
      fullName: 'Ravi Kumar',
      email: 'ravi1123@example.com',
      phone: '8877556622',
      roleId: stockRoleA.id,
      designation: 'Inventory Lead',
      passwordMode: 'manual',
      initialPassword: 'TempPass!2026',
    });
    expect(addRavi.status).toBe(201);
    expect(addRavi.body.data.employeeCode).toBe('EMP-0002');
    expect(addRavi.body.data.temporaryPassword).toBe('TempPass!2026');
    expect(addRavi.body.data.mustChangePassword).toBe(true);

    // Owner A adds second employee with auto-generated password
    const addMeera = await ownerA.post('/api/v1/organizations/staff').send({
      fullName: 'Meera Nair',
      email: 'meera@example.com',
      roleId: cashierRoleA.id,
      passwordMode: 'auto',
    });
    expect(addMeera.status).toBe(201);
    expect(addMeera.body.data.employeeCode).toBe('EMP-0003');
    expect(addMeera.body.data.temporaryPassword).toBeTypeOf('string');
    expect(addMeera.body.data.temporaryPassword.length).toBeGreaterThanOrEqual(8);

    // Owner B generates independent EMP-0002 in Org B
    const addOrgB = await ownerB.post('/api/v1/organizations/staff').send({
      fullName: 'Suresh Patil',
      email: 'suresh@example.com',
      roleId: cashierRoleB.id,
      passwordMode: 'auto',
    });
    expect(addOrgB.status).toBe(201);
    expect(addOrgB.body.data.employeeCode).toBe('EMP-0002');

    // Audit log must NEVER store temporary passwords
    const auditCheck = await ctx.dbProvider.db.execute(
      `SELECT metadata::text AS meta FROM audit_logs WHERE organization_id = '${orgAId}' AND action = 'staff.added'`,
    );
    const metaCombined = JSON.stringify(auditCheck.rows);
    expect(metaCombined).not.toContain('TempPass!2026');
    expect(metaCombined).not.toContain(addMeera.body.data.temporaryPassword);

    // Ravi signs in with temporary password -> blocked from business routes until changing password
    const raviAgent = request.agent(ctx.app);
    const loginRes = await raviAgent.post('/api/v1/auth/login').send({
      email: 'ravi1123@example.com',
      password: 'TempPass!2026',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.mustChangePassword).toBe(true);

    const blockedRes = await raviAgent.get('/api/v1/products');
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Ravi completes initial password change
    const changeRes = await raviAgent.post('/api/v1/auth/change-initial-password').send({
      newPassword: 'RaviPersonal!999',
    });
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.changed).toBe(true);

    // Protected route now works cleanly, while owner settings remain forbidden (403)
    const allowedRes = await raviAgent.get('/api/v1/products');
    expect(allowedRes.status).toBe(200);
    const settingsForbidden = await raviAgent.get('/api/v1/organizations/current');
    expect(settingsForbidden.status).toBe(200); // wait: settings:manage is on PUT, let's check PUT
    const settingsPut = await raviAgent.put('/api/v1/organizations/settings').send({
      allowNegativeStock: true,
    });
    expect(settingsPut.status).toBe(403);

    // Re-login with new personal password works
    const raviAgent2 = request.agent(ctx.app);
    const relogin = await raviAgent2.post('/api/v1/auth/login').send({
      email: 'ravi1123@example.com',
      password: 'RaviPersonal!999',
    });
    expect(relogin.status).toBe(200);
    expect(relogin.body.data.mustChangePassword).toBe(false);
  });

  it('2. Restricts password reset strictly to Business Owner of the employee organization and enforces deactivation', async () => {
    const staffListRes = await ownerA.get('/api/v1/organizations/staff');
    expect(staffListRes.status).toBe(200);
    const raviRow = staffListRes.body.data.find(
      (m: { email: string }) => m.email === 'ravi1123@example.com',
    );
    expect(raviRow).toBeDefined();
    expect(raviRow.hasAuthAccount).toBe(true);

    // Org B owner cannot reset Org A employee password
    const crossOrgReset = await ownerB
      .post(`/api/v1/organizations/staff/${raviRow.membershipId}/reset-password`)
      .send({ mode: 'auto' });
    expect(crossOrgReset.status).toBe(404);

    // Business Admin (non-owner) cannot reset employee password
    const adminRoleA = rolesA.find((r) => r.code === 'business_admin')!;
    const addAdmin = await ownerA.post('/api/v1/organizations/staff').send({
      fullName: 'Admin User',
      email: 'adminA@example.com',
      roleId: adminRoleA.id,
      passwordMode: 'manual',
      initialPassword: 'AdminPass!123',
    });
    expect(addAdmin.status).toBe(201);
    const adminAgent = request.agent(ctx.app);
    await adminAgent.post('/api/v1/auth/login').send({
      email: 'adminA@example.com',
      password: 'AdminPass!123',
    });
    await adminAgent.post('/api/v1/auth/change-initial-password').send({
      newPassword: 'AdminPersonal!456',
    });
    const nonOwnerReset = await adminAgent
      .post(`/api/v1/organizations/staff/${raviRow.membershipId}/reset-password`)
      .send({ mode: 'auto' });
    expect(nonOwnerReset.status).toBe(403);

    // Owner A resets Ravi Kumar's password
    const ownerReset = await ownerA
      .post(`/api/v1/organizations/staff/${raviRow.membershipId}/reset-password`)
      .send({ mode: 'manual', newPassword: 'ResetTemp!777' });
    expect(ownerReset.status).toBe(200);
    expect(ownerReset.body.data.temporaryPassword).toBe('ResetTemp!777');
    expect(ownerReset.body.data.mustChangePassword).toBe(true);

    // Ravi signs in with new temporary password and is prompted again to change it
    const raviTempAgent = request.agent(ctx.app);
    const tempLogin = await raviTempAgent.post('/api/v1/auth/login').send({
      email: 'ravi1123@example.com',
      password: 'ResetTemp!777',
    });
    expect(tempLogin.status).toBe(200);
    expect(tempLogin.body.data.mustChangePassword).toBe(true);

    const blockedAfterReset = await raviTempAgent.get('/api/v1/products');
    expect(blockedAfterReset.status).toBe(403);

    // Deactivate Ravi -> immediately blocked even with valid session
    await raviTempAgent.post('/api/v1/auth/change-initial-password').send({
      newPassword: 'RaviFinal!888',
    });
    const deactRes = await ownerA
      .put(`/api/v1/organizations/staff/${raviRow.membershipId}`)
      .send({ isActive: false });
    expect(deactRes.status).toBe(200);

    const afterDeact = await raviTempAgent
      .get('/api/v1/products')
      .set('X-Organization-Id', orgAId);
    expect(afterDeact.status).toBe(403);

    // Reactivate Ravi -> access restored cleanly
    await ownerA
      .put(`/api/v1/organizations/staff/${raviRow.membershipId}`)
      .send({ isActive: true });
    const afterReact = await raviTempAgent
      .get('/api/v1/products')
      .set('X-Organization-Id', orgAId);
    expect(afterReact.status).toBe(200);
  });

  it('3. Supports Employee ID login, multi-org single Auth identity without duplicates, and redacts owner financials/costs', async () => {
    const cashierRoleA = rolesA.find((r) => r.code === 'cashier')!;
    const cashierRoleB = rolesB.find((r) => r.code === 'cashier')!;

    // Same-org duplicate email is rejected with 409 Conflict
    const sameOrgDup = await ownerA.post('/api/v1/organizations/staff').send({
      fullName: 'Ravi Kumar Duplicate',
      email: 'RAVI1123@example.com',
      roleId: cashierRoleA.id,
      passwordMode: 'auto',
    });
    expect(sameOrgDup.status).toBe(409);

    // Multi-org: Owner B authorizes Ravi under Org B using the SAME single Auth identity without duplicating user rows or changing password
    const crossBizAdd = await ownerB.post('/api/v1/organizations/staff').send({
      fullName: 'Ravi Kumar',
      email: 'RAVI1123@example.com',
      roleId: cashierRoleB.id,
      passwordMode: 'auto',
    });
    expect(crossBizAdd.status).toBe(201);
    expect(crossBizAdd.body.data.existingUser).toBe(true);
    expect(crossBizAdd.body.data.temporaryPassword).toBeNull();
    expect(crossBizAdd.body.data.employeeCode).toBe('EMP-0003');

    // Employee ID login resolves organization context cleanly (EMP-0002 + Business Name)
    const empIdAgent = request.agent(ctx.app);
    const badEmpId = await empIdAgent.post('/api/v1/auth/login').send({
      identifier: 'EMP-9999',
      password: 'RaviFinal!888',
    });
    expect(badEmpId.status).toBe(401);

    const empIdLogin = await empIdAgent.post('/api/v1/auth/login').send({
      identifier: 'EMP-0002',
      organizationName: 'Alpha Hardware',
      password: 'RaviFinal!888',
    });
    expect(empIdLogin.status).toBe(200);
    expect(empIdLogin.body.data.user.email).toBe('ravi1123@example.com');

    // Owner A creates a unit & product with purchase cost 450, selling price 700
    const unitRes = await ownerA.get('/api/v1/units');
    const unitId = unitRes.body.data[0].id;
    const prodRes = await ownerA.post('/api/v1/products').send({
      name: 'LED Worklight',
      sku: 'LED-001',
      unitId,
      purchasePrice: 450,
      sellingPrice: 700,
      taxRate: 18,
      openingStock: 20,
    });
    expect(prodRes.status).toBe(201);

    // Billing/Cashier user in Org A logs in
    const addBilling = await ownerA.post('/api/v1/organizations/staff').send({
      fullName: 'Billing Clerk',
      email: 'billing@example.com',
      roleId: cashierRoleA.id,
      passwordMode: 'manual',
      initialPassword: 'BillTemp!2026',
    });
    expect(addBilling.status).toBe(201);

    const billAgent = request.agent(ctx.app);
    await billAgent.post('/api/v1/auth/login').send({
      email: 'billing@example.com',
      password: 'BillTemp!2026',
    });
    await billAgent.post('/api/v1/auth/change-initial-password').send({
      newPassword: 'BillPersonal!789',
    });

    // Deactivated login returns explicit inactive message (never requiresOnboarding)
    const billProd = await billAgent.get('/api/v1/products').set('X-Organization-Id', orgAId);
    expect(billProd.status).toBe(200);
    expect(Number(billProd.body.data.items[0].sellingPrice)).toBe(700);
    expect(billProd.body.data.items[0].purchasePrice).toBeNull();

    const billDash = await billAgent.get('/api/v1/dashboard/summary').set('X-Organization-Id', orgAId);
    expect(billDash.status).toBe(200);
    expect(billDash.body.data.grossProfit).toBeNull();
    expect(billDash.body.data.rangeExpenses).toBeNull();
    expect(billDash.body.data.outstandingPayables).toBeNull();
    expect(billDash.body.data.totalProducts).toBe(1);
  });
});

