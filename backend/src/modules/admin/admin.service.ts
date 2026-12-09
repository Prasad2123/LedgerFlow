import { and, desc, eq, ilike, isNull, ne, or, sql } from 'drizzle-orm';
import {
  auditLogs,
  membershipRoles,
  organizationMemberships,
  organizations,
  products,
  roles,
  salesInvoices,
  users,
} from '../../database/schema.js';
import type { DatabaseProvider } from '../../providers/interfaces.js';
import { NotFoundError } from '../../utils/errors.js';
import { todayIsoDate } from '../../utils/money.js';
import { buildPaginatedResult } from '../../utils/pagination.js';

export type AdminOwnerStatusFilter = 'all' | 'active' | 'suspended' | 'pending_verification';

function deriveAccountStatus(
  orgActive: boolean,
  ownerActive: boolean,
  emailVerified: boolean,
): 'active' | 'suspended' | 'pending_verification' {
  if (!orgActive || !ownerActive) return 'suspended';
  if (!emailVerified) return 'pending_verification';
  return 'active';
}

export class AdminService {
  constructor(private readonly dbProvider: DatabaseProvider) {}

  private async getAggregateCountsForOrg(organizationId: string) {
    return this.dbProvider.withTenant(organizationId, async (tx) => {
      const [invCount] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(salesInvoices)
        .where(and(eq(salesInvoices.organizationId, organizationId), isNull(salesInvoices.deletedAt)));
      const [prodCount] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(products)
        .where(and(eq(products.organizationId, organizationId), isNull(products.deletedAt)));
      return {
        totalInvoicesCount: invCount?.count ?? 0,
        totalProductsCount: prodCount?.count ?? 0,
      };
    });
  }

  async getOverview() {
    const dbOk = await this.dbProvider.healthCheck('admin-overview');

    const [orgTotals] = await this.dbProvider.db
      .select({
        totalOrganizations: sql<number>`count(*)::int`,
        activeOrganizations: sql<number>`count(*) FILTER (WHERE ${organizations.isActive} = true AND ${users.isActive} = true)::int`,
        suspendedAccounts: sql<number>`count(*) FILTER (WHERE ${organizations.isActive} = false OR ${users.isActive} = false)::int`,
        pendingVerificationAccounts: sql<number>`count(*) FILTER (WHERE ${organizations.isActive} = true AND ${users.isActive} = true AND ${users.emailVerified} = false)::int`,
        totalBusinessOwners: sql<number>`count(DISTINCT ${organizations.ownerUserId})::int`,
        signupsToday: sql<number>`count(*) FILTER (WHERE ${organizations.createdAt} >= date_trunc('day', NOW()))::int`,
        signupsLast7Days: sql<number>`count(*) FILTER (WHERE ${organizations.createdAt} >= NOW() - interval '7 days')::int`,
        signupsLast30Days: sql<number>`count(*) FILTER (WHERE ${organizations.createdAt} >= NOW() - interval '30 days')::int`,
      })
      .from(organizations)
      .innerJoin(users, eq(users.id, organizations.ownerUserId))
      .where(ne(users.platformRole, 'SUPER_ADMIN'));

    const [staffRes] = await this.dbProvider.db
      .select({
        totalStaffSeats: sql<number>`count(*)::int`,
      })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.isActive, true));

    const recentRows = await this.dbProvider.db
      .select({
        organizationId: organizations.id,
        organizationName: organizations.name,
        businessType: organizations.businessType,
        city: organizations.city,
        state: organizations.state,
        orgActive: organizations.isActive,
        createdAt: organizations.createdAt,
        ownerId: users.id,
        ownerName: users.fullName,
        ownerEmail: users.email,
        ownerActive: users.isActive,
        emailVerified: users.emailVerified,
        lastLoginAt: users.lastLoginAt,
      })
      .from(organizations)
      .innerJoin(users, eq(users.id, organizations.ownerUserId))
      .where(ne(users.platformRole, 'SUPER_ADMIN'))
      .orderBy(desc(organizations.createdAt))
      .limit(8);

    return {
      kpis: {
        totalOrganizations: orgTotals?.totalOrganizations ?? 0,
        totalBusinessOwners: orgTotals?.totalBusinessOwners ?? 0,
        activeAccounts: orgTotals?.activeOrganizations ?? 0,
        suspendedAccounts: orgTotals?.suspendedAccounts ?? 0,
        pendingVerificationAccounts: orgTotals?.pendingVerificationAccounts ?? 0,
        totalStaffSeats: staffRes?.totalStaffSeats ?? 0,
        signupsToday: orgTotals?.signupsToday ?? 0,
        signupsLast7Days: orgTotals?.signupsLast7Days ?? 0,
        signupsLast30Days: orgTotals?.signupsLast30Days ?? 0,
      },
      platformHealth: {
        database: dbOk ? 'connected' : 'disconnected',
        apiStatus: 'operational',
        checkedAt: new Date().toISOString(),
      },
      recentSignups: recentRows.map((r) => ({
        organizationId: r.organizationId,
        organizationName: r.organizationName,
        businessType: r.businessType,
        location: [r.city, r.state].filter(Boolean).join(', ') || '—',
        ownerName: r.ownerName,
        ownerEmail: r.ownerEmail,
        accountStatus: deriveAccountStatus(r.orgActive, r.ownerActive, r.emailVerified),
        emailVerified: r.emailVerified,
        createdAt: r.createdAt,
        lastLoginAt: r.lastLoginAt,
      })),
    };
  }

  async listOwners(query: {
    page: number;
    limit: number;
    search?: string;
    status?: AdminOwnerStatusFilter;
  }) {
    const conditions = [ne(users.platformRole, 'SUPER_ADMIN')];

    if (query.search?.trim()) {
      const pattern = `%${query.search.trim()}%`;
      conditions.push(
        or(
          ilike(users.fullName, pattern),
          ilike(users.email, pattern),
          ilike(organizations.name, pattern),
          ilike(organizations.gstin, pattern),
          ilike(organizations.city, pattern),
        )!,
      );
    }

    if (query.status === 'suspended') {
      conditions.push(or(eq(organizations.isActive, false), eq(users.isActive, false))!);
    } else if (query.status === 'pending_verification') {
      conditions.push(
        and(eq(organizations.isActive, true), eq(users.isActive, true), eq(users.emailVerified, false))!,
      );
    } else if (query.status === 'active') {
      conditions.push(
        and(eq(organizations.isActive, true), eq(users.isActive, true), eq(users.emailVerified, true))!,
      );
    }

    const whereClause = and(...conditions);

    const [{ count }] = await this.dbProvider.db
      .select({ count: sql<number>`count(*)::int` })
      .from(organizations)
      .innerJoin(users, eq(users.id, organizations.ownerUserId))
      .where(whereClause);

    const rows = await this.dbProvider.db
      .select({
        organizationId: organizations.id,
        organizationName: organizations.name,
        businessType: organizations.businessType,
        gstin: organizations.gstin,
        city: organizations.city,
        state: organizations.state,
        orgActive: organizations.isActive,
        createdAt: organizations.createdAt,
        ownerId: users.id,
        ownerName: users.fullName,
        ownerEmail: users.email,
        ownerPhone: users.phone,
        ownerActive: users.isActive,
        emailVerified: users.emailVerified,
        lastLoginAt: users.lastLoginAt,
      })
      .from(organizations)
      .innerJoin(users, eq(users.id, organizations.ownerUserId))
      .where(whereClause)
      .orderBy(desc(organizations.createdAt))
      .limit(query.limit)
      .offset((query.page - 1) * query.limit);

    const enriched = await Promise.all(
      rows.map(async (r) => {
        const [staff] = await this.dbProvider.db
          .select({ count: sql<number>`count(*)::int` })
          .from(organizationMemberships)
          .where(eq(organizationMemberships.organizationId, r.organizationId));

        const aggregates = await this.getAggregateCountsForOrg(r.organizationId);

        return {
          organizationId: r.organizationId,
          organizationName: r.organizationName,
          businessType: r.businessType,
          gstin: r.gstin,
          location: [r.city, r.state].filter(Boolean).join(', ') || '—',
          ownerId: r.ownerId,
          ownerName: r.ownerName,
          ownerEmail: r.ownerEmail,
          ownerPhone: r.ownerPhone,
          emailVerified: r.emailVerified,
          accountStatus: deriveAccountStatus(r.orgActive, r.ownerActive, r.emailVerified),
          staffCount: staff?.count ?? 0,
          totalInvoicesCount: aggregates.totalInvoicesCount,
          totalProductsCount: aggregates.totalProductsCount,
          createdAt: r.createdAt,
          lastLoginAt: r.lastLoginAt,
        };
      }),
    );

    return buildPaginatedResult(enriched, count ?? 0, query.page, query.limit);
  }

  async getOwnerDetail(organizationId: string) {
    const [row] = await this.dbProvider.db
      .select({
        organizationId: organizations.id,
        organizationName: organizations.name,
        businessType: organizations.businessType,
        email: organizations.email,
        phone: organizations.phone,
        city: organizations.city,
        state: organizations.state,
        country: organizations.country,
        gstRegistered: organizations.gstRegistered,
        gstin: organizations.gstin,
        currency: organizations.currency,
        orgActive: organizations.isActive,
        createdAt: organizations.createdAt,
        ownerId: users.id,
        ownerName: users.fullName,
        ownerEmail: users.email,
        ownerPhone: users.phone,
        ownerActive: users.isActive,
        emailVerified: users.emailVerified,
        lastLoginAt: users.lastLoginAt,
      })
      .from(organizations)
      .innerJoin(users, eq(users.id, organizations.ownerUserId))
      .where(and(eq(organizations.id, organizationId), ne(users.platformRole, 'SUPER_ADMIN')))
      .limit(1);

    if (!row) {
      throw new NotFoundError('Business owner account not found');
    }

    const members = await this.dbProvider.db
      .select({
        membershipId: organizationMemberships.id,
        userId: users.id,
        fullName: users.fullName,
        email: users.email,
        employeeCode: organizationMemberships.employeeCode,
        designation: organizationMemberships.designation,
        isOwner: organizationMemberships.isOwner,
        isActive: organizationMemberships.isActive,
        userActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
      })
      .from(organizationMemberships)
      .innerJoin(users, eq(users.id, organizationMemberships.userId))
      .where(eq(organizationMemberships.organizationId, organizationId));

    const staffList = await Promise.all(
      members.map(async (m) => {
        const assignedRoles = await this.dbProvider.db
          .select({ name: roles.name })
          .from(membershipRoles)
          .innerJoin(roles, eq(roles.id, membershipRoles.roleId))
          .where(eq(membershipRoles.membershipId, m.membershipId));
        return {
          userId: m.userId,
          fullName: m.fullName,
          email: m.email,
          employeeCode: m.employeeCode,
          designation: m.designation,
          isOwner: m.isOwner,
          isActive: m.isActive && m.userActive,
          roles: assignedRoles.map((r) => r.name),
          lastLoginAt: m.lastLoginAt,
        };
      }),
    );

    const aggregates = await this.getAggregateCountsForOrg(organizationId);

    return {
      owner: {
        id: row.ownerId,
        fullName: row.ownerName,
        email: row.ownerEmail,
        phone: row.ownerPhone,
        emailVerified: row.emailVerified,
        isActive: row.ownerActive,
        lastLoginAt: row.lastLoginAt,
      },
      organization: {
        id: row.organizationId,
        name: row.organizationName,
        businessType: row.businessType,
        email: row.email,
        phone: row.phone,
        location: [row.city, row.state, row.country].filter(Boolean).join(', '),
        gstRegistered: row.gstRegistered,
        gstin: row.gstin,
        currency: row.currency,
        isActive: row.orgActive,
        createdAt: row.createdAt,
      },
      accountStatus: deriveAccountStatus(row.orgActive, row.ownerActive, row.emailVerified),
      aggregates: {
        staffCount: staffList.length,
        totalInvoicesCount: aggregates.totalInvoicesCount,
        totalProductsCount: aggregates.totalProductsCount,
      },
      staff: staffList,
    };
  }

  async updateOwnerStatus(
    organizationId: string,
    adminUserId: string,
    action: 'activate' | 'suspend' | 'verify_email',
  ) {
    const [org] = await this.dbProvider.db
      .select({ id: organizations.id, ownerUserId: organizations.ownerUserId, name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    if (!org) throw new NotFoundError('Organization not found');

    if (action === 'verify_email') {
      await this.dbProvider.db
        .update(users)
        .set({ emailVerified: true, updatedAt: new Date() })
        .where(eq(users.id, org.ownerUserId));
    } else {
      const nextActive = action === 'activate';
      await this.dbProvider.transaction(async (tx) => {
        await tx
          .update(organizations)
          .set({ isActive: nextActive, updatedAt: new Date() })
          .where(eq(organizations.id, organizationId));
        await tx
          .update(users)
          .set({ isActive: nextActive, updatedAt: new Date() })
          .where(eq(users.id, org.ownerUserId));
      });
    }

    await this.dbProvider.withTenant(organizationId, async (tx) => {
      await tx.insert(auditLogs).values({
        organizationId,
        userId: adminUserId,
        action: `admin.${action}`,
        entityType: 'organization',
        entityId: organizationId,
        metadata: { performedBy: 'SUPER_ADMIN', organizationName: org.name },
      });
    });

    return this.getOwnerDetail(organizationId);
  }

  async getPlatformActivity() {
    // Platform-wide high-level account lifecycle events only (zero operational invoice/inventory rows)
    const signups = await this.dbProvider.db
      .select({
        eventType: sql<string>`'signup'`,
        actorName: users.fullName,
        actorEmail: users.email,
        organizationName: organizations.name,
        timestamp: organizations.createdAt,
        status: sql<string>`CASE WHEN ${organizations.isActive} THEN 'active' ELSE 'suspended' END`,
      })
      .from(organizations)
      .innerJoin(users, eq(users.id, organizations.ownerUserId))
      .where(ne(users.platformRole, 'SUPER_ADMIN'))
      .orderBy(desc(organizations.createdAt))
      .limit(30);

    const recentLogins = await this.dbProvider.db
      .select({
        eventType: sql<string>`'login'`,
        actorName: users.fullName,
        actorEmail: users.email,
        organizationName: organizations.name,
        timestamp: users.lastLoginAt,
        status: sql<string>`CASE WHEN ${users.isActive} THEN 'active' ELSE 'suspended' END`,
      })
      .from(users)
      .leftJoin(organizations, eq(organizations.ownerUserId, users.id))
      .where(sql`${users.lastLoginAt} IS NOT NULL`)
      .orderBy(desc(users.lastLoginAt))
      .limit(30);

    const items = [...signups, ...recentLogins]
      .filter((i) => i.timestamp)
      .sort((a, b) => new Date(String(b.timestamp)).getTime() - new Date(String(a.timestamp)).getTime())
      .slice(0, 40)
      .map((i) => ({
        eventType: i.eventType,
        actorName: i.actorName,
        actorEmail: i.actorEmail,
        organizationName: i.organizationName || 'Platform Administration',
        timestamp: i.timestamp,
        status: i.status,
      }));

    return { items };
  }

  /**
   * Super Admin Profit-Share Analytics (Strict Bird's-Eye View).
   * Returns aggregated revenue, expenses, net profit & share % per organization ONLY —
   * zero individual invoices, inventory items, or customer/supplier contacts.
   */
  async getProfitShareAnalytics(range: '30d' | '90d' | 'fy' | 'all' = 'fy') {
    const today = todayIsoDate();
    let fromDate: string | null = null;
    if (range === '30d') {
      const d = new Date(`${today}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 29);
      fromDate = d.toISOString().slice(0, 10);
    } else if (range === '90d') {
      const d = new Date(`${today}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 89);
      fromDate = d.toISOString().slice(0, 10);
    } else if (range === 'fy') {
      const yr = Number(today.slice(0, 4));
      const mo = Number(today.slice(5, 7));
      fromDate = `${mo >= 4 ? yr : yr - 1}-04-01`;
    }

    const orgRows = await this.dbProvider.db
      .select({
        organizationId: organizations.id,
        organizationName: organizations.name,
        orgActive: organizations.isActive,
        ownerName: users.fullName,
        ownerEmail: users.email,
      })
      .from(organizations)
      .innerJoin(users, eq(users.id, organizations.ownerUserId))
      .where(ne(users.platformRole, 'SUPER_ADMIN'));

    const monthlyMap = new Map<string, { revenue: number; netProfit: number; orgs: Set<string> }>();

    const perOrg = await Promise.all(
      orgRows.map(async (org) => {
        const totals = await this.dbProvider.withTenant(org.organizationId, async (tx) => {
          const salesFilter = fromDate ? sql`AND invoice_date >= ${fromDate}` : sql``;
          const expFilter = fromDate ? sql`AND expense_date >= ${fromDate}` : sql``;

          const sRes = await tx.execute(sql`
            SELECT
              COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS revenue,
              COALESCE(SUM(cost_total), 0)::numeric(14,2) AS cogs
            FROM sales_invoices
            WHERE organization_id = ${org.organizationId}
              AND deleted_at IS NULL
              AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
              AND status IN ('finalized', 'partially_paid', 'paid')
              ${salesFilter}
          `);
          const eRes = await tx.execute(sql`
            SELECT COALESCE(SUM(amount), 0)::numeric(14,2) AS expenses
            FROM expenses
            WHERE organization_id = ${org.organizationId}
              AND deleted_at IS NULL
              AND status != 'cancelled'
              ${expFilter}
          `);

          const monthlySRes = await tx.execute(sql`
            SELECT
              TO_CHAR(invoice_date, 'YYYY-MM') AS month,
              COALESCE(SUM(taxable_amount), 0)::numeric(14,2) AS revenue,
              COALESCE(SUM(cost_total), 0)::numeric(14,2) AS cogs
            FROM sales_invoices
            WHERE organization_id = ${org.organizationId}
              AND deleted_at IS NULL
              AND doc_type IN ('tax_invoice', 'pos_bill', 'export_tax', 'sales_adjustment')
              AND status IN ('finalized', 'partially_paid', 'paid')
              ${salesFilter}
            GROUP BY TO_CHAR(invoice_date, 'YYYY-MM')
          `);
          const monthlyERes = await tx.execute(sql`
            SELECT
              TO_CHAR(expense_date, 'YYYY-MM') AS month,
              COALESCE(SUM(amount), 0)::numeric(14,2) AS expenses
            FROM expenses
            WHERE organization_id = ${org.organizationId}
              AND deleted_at IS NULL
              AND status != 'cancelled'
              ${expFilter}
            GROUP BY TO_CHAR(expense_date, 'YYYY-MM')
          `);

          const sr = sRes.rows[0] as { revenue: string; cogs: string };
          const er = eRes.rows[0] as { expenses: string };
          const expByM = new Map(monthlyERes.rows.map((r) => [String(r.month), Number(r.expenses)]));

          for (const ms of monthlySRes.rows) {
            const m = String(ms.month);
            const curr = monthlyMap.get(m) ?? { revenue: 0, netProfit: 0, orgs: new Set<string>() };
            const mRev = Number(ms.revenue);
            const mProfit = mRev - Number(ms.cogs) - (expByM.get(m) ?? 0);
            curr.revenue += mRev;
            curr.netProfit += mProfit;
            curr.orgs.add(org.organizationId);
            monthlyMap.set(m, curr);
          }

          const revenue = Number(sr.revenue);
          const expenses = Number(er.expenses);
          const cogs = Number(sr.cogs);
          const netProfit = Number((revenue - cogs - expenses).toFixed(2));
          const profitMarginPct = revenue > 0 ? Number(((netProfit / revenue) * 100).toFixed(1)) : 0;

          return { revenue, expenses: Number((cogs + expenses).toFixed(2)), netProfit, profitMarginPct };
        });

        return {
          organizationId: org.organizationId,
          organizationName: org.organizationName,
          ownerName: org.ownerName,
          ownerEmail: org.ownerEmail,
          orgActive: org.orgActive,
          totalRevenue: totals.revenue,
          totalExpenses: totals.expenses,
          netProfit: totals.netProfit,
          profitMarginPct: totals.profitMarginPct,
        };
      }),
    );

    const totalPlatformRevenue = Number(
      perOrg.reduce((s, o) => s + o.totalRevenue, 0).toFixed(2),
    );
    const totalPlatformExpenses = Number(
      perOrg.reduce((s, o) => s + o.totalExpenses, 0).toFixed(2),
    );
    const totalPlatformNetProfit = Number(
      perOrg.reduce((s, o) => s + o.netProfit, 0).toFixed(2),
    );
    const positiveProfitDenominator = perOrg.reduce(
      (s, o) => s + (o.netProfit > 0 ? o.netProfit : 0),
      0,
    );

    const ownerProfitShare = perOrg
      .sort((a, b) => b.netProfit - a.netProfit)
      .map((o) => ({
        organizationId: o.organizationId,
        organizationName: o.organizationName,
        ownerName: o.ownerName,
        ownerEmail: o.ownerEmail,
        totalRevenue: o.totalRevenue,
        totalExpenses: o.totalExpenses,
        netProfit: o.netProfit,
        profitMarginPct: o.profitMarginPct,
        profitSharePct:
          positiveProfitDenominator > 0 && o.netProfit > 0
            ? Number(((o.netProfit / positiveProfitDenominator) * 100).toFixed(1))
            : 0,
      }));

    const monthlyPlatformTrend = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({
        month,
        totalRevenue: Number(v.revenue.toFixed(2)),
        totalNetProfit: Number(v.netProfit.toFixed(2)),
        activeBusinesses: v.orgs.size,
      }));

    const avgProfitMargin =
      totalPlatformRevenue > 0
        ? Number(((totalPlatformNetProfit / totalPlatformRevenue) * 100).toFixed(1))
        : 0;

    return {
      range,
      platformSummary: {
        totalPlatformRevenue,
        totalPlatformExpenses,
        totalPlatformNetProfit,
        avgProfitMargin,
        activeOrganizationsCount: perOrg.filter((o) => o.orgActive).length,
      },
      ownerProfitShare,
      monthlyPlatformTrend,
    };
  }
}
