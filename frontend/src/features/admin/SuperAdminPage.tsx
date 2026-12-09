import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Ban,
  Building2,
  CheckCircle2,
  Database,
  MailCheck,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatCard } from '../../components/ui/Card';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import { formatDate } from '../../utils/format';
import { SuperAdminProfitTab } from './SuperAdminProfitTab';

export type AdminSection = 'overview' | 'profit-share' | 'owners' | 'activity';

interface OverviewResponse {
  kpis: {
    totalOrganizations: number;
    totalBusinessOwners: number;
    activeAccounts: number;
    suspendedAccounts: number;
    pendingVerificationAccounts: number;
    totalStaffSeats: number;
    signupsToday: number;
    signupsLast7Days: number;
    signupsLast30Days: number;
  };
  platformHealth: {
    database: string;
    apiStatus: string;
    checkedAt: string;
  };
  recentSignups: Array<{
    organizationId: string;
    organizationName: string;
    businessType: string;
    location: string;
    ownerName: string;
    ownerEmail: string;
    accountStatus: 'active' | 'suspended' | 'pending_verification';
    emailVerified: boolean;
    createdAt: string;
    lastLoginAt: string | null;
  }>;
}

interface OwnerRow {
  organizationId: string;
  organizationName: string;
  businessType: string;
  gstin: string | null;
  location: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string | null;
  emailVerified: boolean;
  accountStatus: 'active' | 'suspended' | 'pending_verification';
  staffCount: number;
  totalInvoicesCount: number;
  totalProductsCount: number;
  createdAt: string;
  lastLoginAt: string | null;
}

interface OwnerDetailResponse {
  owner: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    emailVerified: boolean;
    isActive: boolean;
    lastLoginAt: string | null;
  };
  organization: {
    id: string;
    name: string;
    businessType: string;
    email: string | null;
    phone: string | null;
    location: string;
    gstRegistered: boolean;
    gstin: string | null;
    currency: string;
    isActive: boolean;
    createdAt: string;
  };
  accountStatus: 'active' | 'suspended' | 'pending_verification';
  aggregates: {
    staffCount: number;
    totalInvoicesCount: number;
    totalProductsCount: number;
  };
  staff: Array<{
    userId: string;
    fullName: string;
    email: string;
    employeeCode: string | null;
    designation: string | null;
    isOwner: boolean;
    isActive: boolean;
    roles: string[];
    lastLoginAt: string | null;
  }>;
}

function AdminStatusBadge({ status }: { status: 'active' | 'suspended' | 'pending_verification' }) {
  if (status === 'suspended') return <Badge variant="danger">Suspended</Badge>;
  if (status === 'pending_verification') return <Badge variant="warning">Pending Verification</Badge>;
  return <Badge variant="success">Active</Badge>;
}

export function SuperAdminPage({ section }: { section: AdminSection }) {
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'pending_verification'>('all');
  const [page, setPage] = useState(1);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);

  const overviewQ = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiClient.get<OverviewResponse>('/admin/overview'),
    enabled: section === 'overview',
  });

  const ownersQ = useQuery({
    queryKey: ['admin-owners', page, search, statusFilter],
    queryFn: () => {
      const p = new URLSearchParams({
        page: String(page),
        limit: '20',
        status: statusFilter,
      });
      if (search.trim()) p.set('search', search.trim());
      return apiClient.get<{
        items: OwnerRow[];
        pagination: { page: number; totalPages: number; total: number };
      }>(`/admin/owners?${p.toString()}`);
    },
    enabled: section === 'owners',
  });

  const detailQ = useQuery({
    queryKey: ['admin-owner-detail', selectedOrgId],
    queryFn: () => apiClient.get<OwnerDetailResponse>(`/admin/owners/${selectedOrgId}`),
    enabled: Boolean(selectedOrgId),
  });

  const activityQ = useQuery({
    queryKey: ['admin-activity'],
    queryFn: () =>
      apiClient.get<{
        items: Array<{
          eventType: string;
          actorName: string;
          actorEmail: string;
          organizationName: string;
          timestamp: string;
          status: string;
        }>;
      }>('/admin/activity'),
    enabled: section === 'activity',
  });

  const statusMutation = useMutation({
    mutationFn: ({ orgId, action }: { orgId: string; action: 'activate' | 'suspend' | 'verify_email' }) =>
      apiClient.patch(`/admin/owners/${orgId}/status`, { action }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-owners'] });
      qc.invalidateQueries({ queryKey: ['admin-overview'] });
      qc.invalidateQueries({ queryKey: ['admin-owner-detail', selectedOrgId] });
      showToast('success', 'Account status updated');
    },
    onError: (err) => {
      showToast('error', 'Action failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  return (
    <div className="space-y-6">
      {section === 'overview' && (
        <>
          <PageHeader
            title="Platform Overview"
            subtitle="Bird’s-eye platform oversight across registered businesses, owner accounts, and system health"
          />

          {overviewQ.data && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                  label="Registered Businesses"
                  value={overviewQ.data.kpis.totalOrganizations}
                  subtext={`${overviewQ.data.kpis.totalBusinessOwners} Business Owners`}
                  icon={Building2}
                />
                <StatCard
                  label="Active vs Suspended"
                  value={`${overviewQ.data.kpis.activeAccounts} / ${overviewQ.data.kpis.suspendedAccounts}`}
                  subtext={`${overviewQ.data.kpis.pendingVerificationAccounts} Pending Verification`}
                  icon={ShieldCheck}
                />
                <StatCard
                  label="Platform Staff Seats"
                  value={overviewQ.data.kpis.totalStaffSeats}
                  subtext="Active organization memberships"
                  icon={Users}
                />
                <StatCard
                  label="New Signups (30d)"
                  value={overviewQ.data.kpis.signupsLast30Days}
                  subtext={`Today: ${overviewQ.data.kpis.signupsToday} · 7d: ${overviewQ.data.kpis.signupsLast7Days}`}
                  icon={UserPlus}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <Card className="lg:col-span-2 overflow-x-auto">
                  <div className="px-4 py-3 border-b border-line font-semibold text-sm text-ink">
                    Recent Business Signups
                  </div>
                  <table className="w-full text-sm">
                    <thead className="bg-surface-subtle border-b border-line text-left">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Business</th>
                        <th className="px-4 py-2.5 font-medium">Owner</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-4 py-2.5 font-medium">Joined</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {overviewQ.data.recentSignups.map((r) => (
                        <tr key={r.organizationId}>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-ink">{r.organizationName}</div>
                            <div className="text-xs text-ink-secondary capitalize">{r.businessType} · {r.location}</div>
                          </td>
                          <td className="px-4 py-2.5 text-xs">
                            <div className="font-medium text-ink">{r.ownerName}</div>
                            <div className="text-ink-secondary">{r.ownerEmail}</div>
                          </td>
                          <td className="px-4 py-2.5">
                            <AdminStatusBadge status={r.accountStatus} />
                          </td>
                          <td className="px-4 py-2.5 text-xs text-ink-secondary">
                            {formatDate(r.createdAt)}
                          </td>
                        </tr>
                      ))}
                      {overviewQ.data.recentSignups.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-4 py-6 text-center text-ink-secondary">
                            No registered businesses yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </Card>

                <Card className="p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-ink flex items-center gap-2 border-b border-line pb-2">
                    <Database className="h-4 w-4 text-brand" />
                    Platform Health &amp; Scope
                  </h3>
                  <div className="space-y-2.5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-ink-secondary">PostgreSQL Database</span>
                      <Badge variant={overviewQ.data.platformHealth.database === 'connected' ? 'success' : 'danger'}>
                        {overviewQ.data.platformHealth.database}
                      </Badge>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-secondary">API Cluster</span>
                      <Badge variant="success">{overviewQ.data.platformHealth.apiStatus}</Badge>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-secondary">Tenant Privacy Boundary</span>
                      <Badge variant="info">Metadata Only</Badge>
                    </div>
                  </div>
                  <p className="text-xs text-ink-secondary leading-relaxed pt-2 border-t border-line">
                    Strict bird’s-eye oversight is enforced: tenant inventory stock, invoice amounts, financial ledgers, and party contacts remain private and inaccessible from the platform console.
                  </p>
                </Card>
              </div>
              <div className="pt-2 border-t border-line">
                <h2 className="text-base font-semibold text-ink mb-3">
                  Platform Profit-Share &amp; Revenue Overview
                </h2>
                <SuperAdminProfitTab />
              </div>
            </>
          )}
        </>
      )}

      {section === 'profit-share' && (
        <>
          <PageHeader
            title="Profit & Revenue Analytics"
            subtitle="Aggregated profit share distribution, margin comparison, and growth trends across business owners"
          />
          <SuperAdminProfitTab />
        </>
      )}

      {section === 'owners' && (
        <>
          <PageHeader
            title="Business Owners Directory"
            subtitle="Searchable oversight of registered business owners, organization metadata, staff seats, and account controls"
          />

          <Card className="p-4 flex flex-wrap gap-3 items-center justify-between">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search owner name, email, business, GSTIN, or city..."
                className="w-full h-10 pl-9 pr-3 text-sm rounded-md border border-line bg-surface text-ink"
              />
            </div>
            <div className="w-52">
              <Select
                size="sm"
                searchable={false}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as typeof statusFilter);
                  setPage(1);
                }}
              >
                <option value="all">All Account Statuses</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="pending_verification">Pending Verification</option>
              </Select>
            </div>
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-subtle border-b border-line text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Business Owner</th>
                  <th className="px-4 py-3 font-medium">Organization</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Staff</th>
                  <th className="px-4 py-3 font-medium text-right">Invoices / Items</th>
                  <th className="px-4 py-3 font-medium">Created / Last Active</th>
                  <th className="px-4 py-3 font-medium text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(ownersQ.data?.items ?? []).map((row) => (
                  <tr
                    key={row.organizationId}
                    onClick={() => setSelectedOrgId(row.organizationId)}
                    className="hover:bg-surface-subtle/60 cursor-pointer"
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ink">{row.ownerName}</div>
                      <div className="text-xs text-ink-secondary">{row.ownerEmail}</div>
                      {row.ownerPhone && <div className="text-xs text-ink-muted">{row.ownerPhone}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-ink">{row.organizationName}</div>
                      <div className="text-xs text-ink-secondary capitalize">
                        {row.businessType} · {row.location}
                      </div>
                      {row.gstin && <div className="font-mono text-[11px] text-ink-muted">{row.gstin}</div>}
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      <AdminStatusBadge status={row.accountStatus} />
                      <div className="text-[11px] text-ink-secondary">
                        Email: {row.emailVerified ? 'Verified' : 'Unverified'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{row.staffCount}</td>
                    <td className="px-4 py-3 text-right text-xs text-ink-secondary">
                      {row.totalInvoicesCount} invoices · {row.totalProductsCount} items
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-secondary">
                      <div>Joined {formatDate(row.createdAt)}</div>
                      <div>{row.lastLoginAt ? `Active ${formatDate(row.lastLoginAt)}` : 'No login recorded'}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="secondary">
                        View Details
                      </Button>
                    </td>
                  </tr>
                ))}
                {(ownersQ.data?.items ?? []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-ink-secondary">
                      No matching business owner accounts found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </Card>

          {ownersQ.data && ownersQ.data.pagination.totalPages > 1 && (
            <div className="flex items-center justify-end gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <span className="text-xs text-ink-secondary">
                Page {page} of {ownersQ.data.pagination.totalPages}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= ownersQ.data.pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}

      {section === 'activity' && (
        <>
          <PageHeader
            title="Platform Activity"
            subtitle="High-level account signups, login timestamps, and administrative status actions across the platform"
          />
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-subtle border-b border-line text-left">
                <tr>
                  <th className="px-4 py-3 font-medium">Event</th>
                  <th className="px-4 py-3 font-medium">User / Owner</th>
                  <th className="px-4 py-3 font-medium">Organization</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(activityQ.data?.items ?? []).map((ev, idx) => (
                  <tr key={`${ev.actorEmail}-${ev.eventType}-${idx}`}>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase">
                        <Activity className="h-3.5 w-3.5 text-brand" />
                        {ev.eventType}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-ink">{ev.actorName}</div>
                      <div className="text-xs text-ink-secondary">{ev.actorEmail}</div>
                    </td>
                    <td className="px-4 py-2.5 text-ink-secondary">{ev.organizationName}</td>
                    <td className="px-4 py-2.5">
                      <Badge variant={ev.status === 'active' ? 'success' : 'danger'}>{ev.status}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-ink-secondary">
                      {new Date(ev.timestamp).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      {/* Owner Detail Drawer / Modal */}
      <Modal
        open={Boolean(selectedOrgId)}
        onClose={() => setSelectedOrgId(null)}
        title={detailQ.data ? `${detailQ.data.organization.name} · Owner Profile` : 'Business Owner Details'}
        maxWidth="max-w-2xl"
      >
        {detailQ.data ? (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm bg-surface-subtle p-4 rounded-lg border border-line">
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase text-ink-secondary">Owner</p>
                <p className="font-semibold text-ink">{detailQ.data.owner.fullName}</p>
                <p className="text-xs text-ink-secondary">{detailQ.data.owner.email}</p>
                {detailQ.data.owner.phone && <p className="text-xs text-ink-secondary">{detailQ.data.owner.phone}</p>}
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase text-ink-secondary">Organization Profile</p>
                <p className="font-semibold text-ink capitalize">
                  {detailQ.data.organization.businessType} · {detailQ.data.organization.currency}
                </p>
                <p className="text-xs text-ink-secondary">{detailQ.data.organization.location || '—'}</p>
                {detailQ.data.organization.gstin && (
                  <p className="text-xs font-mono text-ink">GSTIN: {detailQ.data.organization.gstin}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-lg border border-line bg-surface">
                <div className="text-lg font-bold text-ink">{detailQ.data.aggregates.staffCount}</div>
                <div className="text-xs text-ink-secondary">Staff Seats</div>
              </div>
              <div className="p-3 rounded-lg border border-line bg-surface">
                <div className="text-lg font-bold text-ink">{detailQ.data.aggregates.totalProductsCount}</div>
                <div className="text-xs text-ink-secondary">Catalog Items (Count)</div>
              </div>
              <div className="p-3 rounded-lg border border-line bg-surface">
                <div className="text-lg font-bold text-ink">{detailQ.data.aggregates.totalInvoicesCount}</div>
                <div className="text-xs text-ink-secondary">Documents (Count)</div>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase text-ink-secondary">
                Staff Roster ({detailQ.data.staff.length})
              </h4>
              <div className="border border-line rounded-lg divide-y divide-line max-h-48 overflow-y-auto">
                {detailQ.data.staff.map((m) => (
                  <div key={m.userId} className="px-3 py-2 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-ink">{m.fullName}</span>
                      {m.employeeCode && <span className="ml-2 font-mono text-ink-muted">({m.employeeCode})</span>}
                      <div className="text-ink-secondary">{m.email}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-ink-secondary">{m.roles.join(', ') || (m.isOwner ? 'Owner' : 'Member')}</span>
                      <Badge variant={m.isActive ? 'success' : 'danger'}>
                        {m.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
              <AdminStatusBadge status={detailQ.data.accountStatus} />
              <div className="flex flex-wrap gap-2">
                {!detailQ.data.owner.emailVerified && (
                  <Button
                    size="sm"
                    variant="secondary"
                    isLoading={statusMutation.isPending}
                    onClick={() =>
                      statusMutation.mutate({
                        orgId: detailQ.data.organization.id,
                        action: 'verify_email',
                      })
                    }
                  >
                    <MailCheck className="h-3.5 w-3.5" />
                    Verify Email
                  </Button>
                )}
                {detailQ.data.accountStatus === 'suspended' ? (
                  <Button
                    size="sm"
                    isLoading={statusMutation.isPending}
                    onClick={() =>
                      statusMutation.mutate({
                        orgId: detailQ.data.organization.id,
                        action: 'activate',
                      })
                    }
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Activate Account
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="danger"
                    isLoading={statusMutation.isPending}
                    onClick={() =>
                      statusMutation.mutate({
                        orgId: detailQ.data.organization.id,
                        action: 'suspend',
                      })
                    }
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Suspend Account
                  </Button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="py-8 text-center text-sm text-ink-secondary">Loading owner details...</div>
        )}
      </Modal>
    </div>
  );
}
