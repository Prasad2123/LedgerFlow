import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSuperAdminSeeded } from '../database/seedSuperAdmin.js';
import { createTestContext } from './testHelpers.js';

describe('Platform Super Admin Role, Bird’s-Eye Oversight & Privacy Isolation', () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let ownerAgent: ReturnType<typeof request.agent>;
  let adminAgent: ReturnType<typeof request.agent>;
  let orgId = '';

  beforeAll(async () => {
    ctx = await createTestContext();
    await ensureSuperAdminSeeded(ctx.dbProvider);

    ownerAgent = request.agent(ctx.app);
    adminAgent = request.agent(ctx.app);

    await ownerAgent.post('/api/v1/auth/register').send({
      email: 'merchant-sa@store.in',
      password: 'Password123!',
      fullName: 'Merchant Owner',
    });
    const onb = await ownerAgent.post('/api/v1/auth/onboarding/complete').send({
      ownerFullName: 'Merchant Owner',
      businessName: 'Merchant Traders',
      businessType: 'retail',
      addressLine1: '10 MG Road',
      city: 'Pune',
      state: 'Maharashtra',
      pinCode: '411001',
      country: 'India',
    });
    orgId = onb.body.data.organization.id;
  }, 30000);

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('authenticates Super Admin at /api/v1/auth/login, sets cookies, and returns role=SUPER_ADMIN in /me', async () => {
    const loginRes = await adminAgent.post('/api/v1/auth/login').send({
      email: 'admin21@ledgeflow.in',
      password: 'ledgerflow@2026%#',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.role).toBe('SUPER_ADMIN');
    expect(loginRes.body.data.user.role).toBe('SUPER_ADMIN');

    const meRes = await adminAgent.get('/api/v1/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.role).toBe('SUPER_ADMIN');
    expect(meRes.body.data.requiresOnboarding).toBe(false);
    expect(meRes.body.data.memberships).toEqual([]);
  });

  it('enforces strict role isolation between SUPER_ADMIN and Business Owners', async () => {
    const ownerTryingAdmin = await ownerAgent.get('/api/v1/admin/overview');
    expect(ownerTryingAdmin.status).toBe(403);

    const adminTryingProducts = await adminAgent.get('/api/v1/products');
    expect(adminTryingProducts.status).toBe(403);

    const adminTryingInvoices = await adminAgent.get('/api/v1/sales/invoices');
    expect(adminTryingInvoices.status).toBe(403);
  });

  it('returns Bird’s-Eye platform overview, owners directory, owner detail, status toggle, and activity without operational data', async () => {
    const overview = await adminAgent.get('/api/v1/admin/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.data.kpis.totalOrganizations).toBeGreaterThanOrEqual(1);
    expect(overview.body.data.kpis.totalBusinessOwners).toBeGreaterThanOrEqual(1);

    const owners = await adminAgent.get('/api/v1/admin/owners');
    expect(owners.status).toBe(200);
    expect(owners.body.data.items.length).toBeGreaterThanOrEqual(1);
    const first = owners.body.data.items.find((o: { organizationId: string }) => o.organizationId === orgId);
    expect(first).toBeTruthy();
    expect(first).toHaveProperty('totalInvoicesCount');
    expect(first).toHaveProperty('totalProductsCount');
    expect(first).not.toHaveProperty('products');
    expect(first).not.toHaveProperty('invoices');
    expect(first).not.toHaveProperty('customers');
    expect(first).not.toHaveProperty('suppliers');

    const detail = await adminAgent.get(`/api/v1/admin/owners/${orgId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.owner.email).toBe('merchant-sa@store.in');
    expect(detail.body.data.staff.length).toBeGreaterThanOrEqual(1);

    const suspended = await adminAgent
      .patch(`/api/v1/admin/owners/${orgId}/status`)
      .send({ action: 'suspend' });
    expect(suspended.status).toBe(200);
    expect(suspended.body.data.accountStatus).toBe('suspended');

    const activated = await adminAgent
      .patch(`/api/v1/admin/owners/${orgId}/status`)
      .send({ action: 'activate' });
    expect(activated.status).toBe(200);
    expect(activated.body.data.accountStatus).toBe('active');

    const activity = await adminAgent.get('/api/v1/admin/activity');
    expect(activity.status).toBe(200);
    expect(Array.isArray(activity.body.data.items)).toBe(true);

    const profitShare = await adminAgent.get('/api/v1/admin/analytics/profit-share?range=fy');
    expect(profitShare.status).toBe(200);
    expect(profitShare.body.data.platformSummary).toHaveProperty('totalPlatformRevenue');
    expect(Array.isArray(profitShare.body.data.ownerProfitShare)).toBe(true);
    expect(Array.isArray(profitShare.body.data.monthlyPlatformTrend)).toBe(true);

    const ownerAnalytics = await ownerAgent.get('/api/v1/reports/analytics?range=30d');
    expect(ownerAnalytics.status).toBe(200);
    expect(ownerAnalytics.body.data).toHaveProperty('kpis');
    expect(ownerAnalytics.body.data).toHaveProperty('trend');
    expect(ownerAnalytics.body.data).toHaveProperty('decisions');
    expect(ownerAnalytics.body.data).toHaveProperty('gstSplit');
    expect(ownerAnalytics.body.data).toHaveProperty('receivablesAgeing');
  });
});
