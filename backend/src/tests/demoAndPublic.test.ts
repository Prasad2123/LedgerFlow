import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseEnvConfig } from '../config/env.js';
import { cleanDemoData, seedDemoData } from '../database/demoManager.js';
import { createTestContext, type TestContext } from './testHelpers.js';

describe('Removable Demo Data System & Public Inquiries Suite', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  }, 30000);

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('1. Rejects DEMO_DATA_ENABLED=true in production configuration', () => {
    expect(() =>
      parseEnvConfig({
        NODE_ENV: 'production',
        AUTH_EMAIL_VERIFICATION_REQUIRED: 'true',
        DEMO_DATA_ENABLED: 'true',
      }),
    ).toThrow(/DEMO_DATA_ENABLED cannot be true in production/i);
  });

  it('2. Seeds demo data idempotently and cleans ONLY demo records without touching real business data', async () => {
    // Create a real user & organization first
    const ownerAgent = request.agent(ctx.app);
    await ownerAgent.post('/api/v1/auth/register').send({
      email: 'realowner@hardware.in',
      password: 'RealPassword!123',
      fullName: 'Real Business Owner',
    });
    const ob = await ownerAgent.post('/api/v1/auth/onboarding/complete').send({
      ownerFullName: 'Real Business Owner',
      businessName: 'Real Hardware Co',
      businessType: 'retail',
      addressLine1: 'MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      pinCode: '560001',
    });
    expect(ob.status).toBe(201);
    const realOrgId = ob.body.data.organization.id;

    // Seed demo dataset cleanly
    const seed1 = await seedDemoData(ctx.dbProvider, ctx.authProvider, {
      allowInTest: true,
      passwordOverride: 'TestDemo!Pass123',
    });
    expect(seed1.alreadySeeded).toBe(false);
    expect(seed1.organizationName).toBe('Hardware Shop Demo');
    expect(seed1.counts.products).toBe(8);

    // Second seed run is idempotent -> zero duplicates
    const seed2 = await seedDemoData(ctx.dbProvider, ctx.authProvider, {
      allowInTest: true,
      passwordOverride: 'TestDemo!Pass123',
    });
    expect(seed2.alreadySeeded).toBe(true);
    expect(seed2.organizationId).toBe(seed1.organizationId);

    // Demo owner signs in and receives real dashboard metrics computed from seeded DB records
    const demoAgent = request.agent(ctx.app);
    const demoLogin = await demoAgent.post('/api/v1/auth/login').send({
      email: 'demo-owner@ledgerflow.local',
      password: 'TestDemo!Pass123',
    });
    expect(demoLogin.status).toBe(200);

    const dash = await demoAgent.get('/api/v1/dashboard/summary');
    expect(dash.status).toBe(200);
    expect(dash.body.data.totalProducts).toBe(8);
    expect(Number(dash.body.data.monthlySales)).toBeGreaterThan(0);

    // Cleanup removes ONLY demo org & demo users, leaving Real Hardware Co untouched
    const clean = await cleanDemoData(ctx.dbProvider, ctx.authProvider);
    expect(clean.removedOrganizations).toBe(1);
    expect(clean.removedDemoUsers).toBe(4);

    const realCheck = await ownerAgent
      .get('/api/v1/organizations/current')
      .set('X-Organization-Id', realOrgId);
    expect(realCheck.status).toBe(200);
    expect(realCheck.body.data.organization.name).toBe('Real Hardware Co');
  }, 30000);

  it('3. Validates, sanitizes, persists and deduplicates public partner inquiries', async () => {
    const cfg = await request(ctx.app).get('/api/v1/public/config');
    expect(cfg.status).toBe(200);
    expect(cfg.body.data.pricingMode).toBe('custom_contact');

    const bad = await request(ctx.app).post('/api/v1/public/partner-inquiries').send({
      fullName: 'A',
      companyName: 'X',
      email: 'not-an-email',
      message: 'short',
    });
    expect(bad.status).toBe(422);

    const ok = await request(ctx.app).post('/api/v1/public/partner-inquiries').send({
      fullName: ' <script>Karan</script> ',
      companyName: 'Karan Advisory LLP',
      email: 'KARAN@advisory.in',
      phone: '+91 9800001111',
      city: 'Pune',
      partnerType: 'accountant_partner',
      message: 'Interested in onboarding retail clients onto LedgerFlow for GST billing.',
    });
    expect(ok.status).toBe(201);
    expect(ok.body.data.id).toBeTruthy();

    // Duplicate within 24h returns 409 Conflict
    const dup = await request(ctx.app).post('/api/v1/public/partner-inquiries').send({
      fullName: 'Karan',
      companyName: 'Karan Advisory LLP',
      email: 'karan@advisory.in',
      partnerType: 'accountant_partner',
      message: 'Duplicate follow up submission for spam guard test.',
    });
    expect(dup.status).toBe(409);
  });
});
