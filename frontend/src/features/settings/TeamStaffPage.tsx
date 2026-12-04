import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  Edit2,
  Eye,
  KeyRound,
  MoreHorizontal,
  ShieldAlert,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader, StatusBadge } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { Select } from '../../components/ui/Select';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';
import type { Warehouse } from '../../types/api';
import { formatDate } from '../../utils/format';

interface StaffRow {
  membershipId: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string | null;
  isOwner: boolean;
  isActive: boolean;
  employeeCode: string | null;
  department: string | null;
  designation: string | null;
  assignedWarehouseId: string | null;
  assignedWarehouseName: string | null;
  mustChangePassword: boolean;
  lastPasswordResetAt: string | null;
  hasAuthAccount: boolean;
  joinedAt: string;
  roles: Array<{ id: string; code: string; name: string }>;
}

interface RoleRow {
  id: string;
  code: string;
  name: string;
}

interface ProvisionedCredentials {
  employeeCode: string | null;
  fullName: string;
  email: string;
  temporaryPassword: string | null;
  existingUser?: boolean;
  title: string;
}

export function TeamStaffPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const isOwner = Boolean(activeOrg?.isOwner);

  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [viewTarget, setViewTarget] = useState<StaffRow | null>(null);
  const [editTarget, setEditTarget] = useState<StaffRow | null>(null);
  const [resetTarget, setResetTarget] = useState<StaffRow | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [credentialsModal, setCredentialsModal] = useState<ProvisionedCredentials | null>(null);
  const [copied, setCopied] = useState(false);

  // Add Employee form state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState('');
  const [designation, setDesignation] = useState('');
  const [roleId, setRoleId] = useState('');
  const [assignedWarehouseId, setAssignedWarehouseId] = useState('');
  const [passwordMode, setPasswordMode] = useState<'auto' | 'manual' | 'invite'>('auto');
  const [initialPassword, setInitialPassword] = useState('');
  const [confirmInitialPassword, setConfirmInitialPassword] = useState('');
  const [formError, setFormError] = useState('');

  // Edit Employee form state
  const [editForm, setEditForm] = useState({
    fullName: '',
    phone: '',
    department: '',
    designation: '',
    roleId: '',
    assignedWarehouseId: '',
  });

  // Reset Password form state
  const [resetMode, setResetMode] = useState<'auto' | 'manual'>('auto');
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetConfirmVal, setResetConfirmVal] = useState('');
  const [resetError, setResetError] = useState('');

  const staffQ = useQuery({
    queryKey: ['staff', activeOrg?.organizationId],
    queryFn: () => apiClient.get<StaffRow[]>('/organizations/staff'),
  });

  const rolesQ = useQuery({
    queryKey: ['roles', activeOrg?.organizationId],
    queryFn: () => apiClient.get<{ roles: RoleRow[] }>('/organizations/roles'),
  });

  const warehousesQ = useQuery({
    queryKey: ['warehouses-staff', activeOrg?.organizationId],
    queryFn: () => apiClient.get<Warehouse[]>('/warehouses'),
  });

  const filteredStaff = useMemo(() => {
    const list = staffQ.data ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.fullName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        (m.employeeCode || '').toLowerCase().includes(q) ||
        (m.designation || '').toLowerCase().includes(q),
    );
  }, [staffQ.data, search]);

  const inviteMutation = useMutation({
    mutationFn: () =>
      apiClient.post<{
        employeeCode: string | null;
        fullName: string;
        email: string;
        temporaryPassword: string | null;
        existingUser: boolean;
      }>('/organizations/staff', {
        email: email.trim(),
        fullName: fullName.trim(),
        phone: phone.trim() || undefined,
        department: department.trim() || undefined,
        designation: designation.trim() || undefined,
        roleId,
        assignedWarehouseId: assignedWarehouseId || null,
        passwordMode,
        initialPassword: passwordMode === 'manual' ? initialPassword : undefined,
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['staff'] });
      setCreateOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setDepartment('');
      setDesignation('');
      setAssignedWarehouseId('');
      setInitialPassword('');
      setConfirmInitialPassword('');
      setFormError('');

      if (res.temporaryPassword || res.existingUser) {
        setCopied(false);
        setCredentialsModal({
          title: res.existingUser ? 'Existing User Added to Organization' : 'Employee Account Created',
          employeeCode: res.employeeCode,
          fullName: res.fullName,
          email: res.email,
          temporaryPassword: res.temporaryPassword,
          existingUser: res.existingUser,
        });
      } else {
        showToast('success', 'Employee invited', `Employee ${res.employeeCode ?? ''} created`);
      }
    },
    onError: (err) => {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to create employee';
      setFormError(msg);
      showToast('error', 'Failed', msg);
    },
  });

  const updateMembershipMutation = useMutation({
    mutationFn: ({
      membershipId,
      patch,
    }: {
      membershipId: string;
      patch: {
        isActive?: boolean;
        roleId?: string;
        fullName?: string;
        phone?: string | null;
        department?: string | null;
        designation?: string | null;
        assignedWarehouseId?: string | null;
      };
    }) => apiClient.put(`/organizations/staff/${membershipId}`, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['staff'] });
      setEditTarget(null);
      showToast('success', 'Employee updated');
    },
    onError: (err) => {
      showToast('error', 'Update failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: () =>
      apiClient.post<{
        membershipId: string;
        employeeCode: string | null;
        email: string;
        fullName: string;
        temporaryPassword: string;
      }>(`/organizations/staff/${resetTarget!.membershipId}/reset-password`, {
        mode: resetMode,
        newPassword: resetMode === 'manual' ? resetPasswordVal : undefined,
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['staff'] });
      setResetTarget(null);
      setResetPasswordVal('');
      setResetConfirmVal('');
      setResetError('');
      setCopied(false);
      setCredentialsModal({
        title: 'Temporary Password Issued',
        employeeCode: res.employeeCode,
        fullName: res.fullName,
        email: res.email,
        temporaryPassword: res.temporaryPassword,
      });
    },
    onError: (err) => {
      const msg = err instanceof ApiClientError ? err.message : 'Unable to reset password';
      setResetError(msg);
      showToast('error', 'Reset failed', msg);
    },
  });

  const rolesList = rolesQ.data?.roles ?? [];
  const warehouses = warehousesQ.data ?? [];

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!fullName.trim() || !email.trim() || !roleId) {
      setFormError('Full name, email address, and role are required.');
      return;
    }
    if (passwordMode === 'manual') {
      if (initialPassword.length < 8) {
        setFormError('Temporary password must be at least 8 characters.');
        return;
      }
      if (initialPassword !== confirmInitialPassword) {
        setFormError('Temporary password and confirmation do not match.');
        return;
      }
    }
    inviteMutation.mutate();
  };

  const handleResetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    if (resetMode === 'manual') {
      if (resetPasswordVal.length < 8) {
        setResetError('Temporary password must be at least 8 characters.');
        return;
      }
      if (resetPasswordVal !== resetConfirmVal) {
        setResetError('Passwords do not match.');
        return;
      }
    }
    resetPasswordMutation.mutate();
  };

  const copyCredentials = async () => {
    if (!credentialsModal) return;
    const text = [
      `Name: ${credentialsModal.fullName}`,
      credentialsModal.employeeCode ? `Employee ID: ${credentialsModal.employeeCode}` : null,
      `Login Email: ${credentialsModal.email}`,
      credentialsModal.temporaryPassword
        ? `Temporary Password: ${credentialsModal.temporaryPassword}`
        : null,
      'Note: Sign in and set your personal password at first login.',
    ]
      .filter(Boolean)
      .join('\n');
    await navigator.clipboard.writeText(text);
    setCopied(true);
    showToast('success', 'Credentials copied to clipboard');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Team &amp; Employee Management"
        subtitle="Manage employees, unique employee IDs, warehouse scope, roles, and login credentials"
        actions={
          <Button
            onClick={() => {
              setFormError('');
              setPasswordMode('auto');
              setRoleId(rolesList.find((r) => r.code === 'cashier')?.id || rolesList.find((r) => r.code !== 'business_owner')?.id || '');
              setCreateOpen(true);
            }}
          >
            <UserPlus className="h-4 w-4" strokeWidth={1.75} />
            Add Employee
          </Button>
        }
      />

      <Card className="overflow-hidden">
        <div className="p-3.5 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="w-full sm:max-w-xs">
            <Input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, or EMP ID..."
            />
          </div>
          <span className="text-xs text-ink-secondary">
            {filteredStaff.length} team member{filteredStaff.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-bg border-b border-line text-xs font-semibold text-ink-secondary uppercase tracking-wider">
                <th className="px-4 py-3 whitespace-nowrap">Emp ID</th>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Role &amp; Assignment</th>
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-sm">
              {staffQ.isLoading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-ink-secondary">
                    Loading employees...
                  </td>
                </tr>
              ) : filteredStaff.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-ink-secondary">
                    No matching employees found.
                  </td>
                </tr>
              ) : (
                filteredStaff.map((member) => (
                  <tr key={member.membershipId} className="hover:bg-surface-bg/70 transition-colors">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="font-mono text-xs font-medium px-2 py-0.5 rounded bg-surface-subtle border border-line text-ink">
                        {member.employeeCode || '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-ink">{member.fullName}</span>
                        {member.isOwner && <Badge variant="info">Owner</Badge>}
                      </div>
                      <p className="text-xs text-ink-secondary">{member.email}</p>
                      {member.phone && <p className="text-[11px] text-ink-muted">{member.phone}</p>}
                    </td>
                    <td className="px-4 py-3">
                      {member.isOwner ? (
                        <span className="text-xs font-medium text-ink">Business Owner</span>
                      ) : (
                        <div className="w-40">
                          <Select
                            size="sm"
                            searchable={false}
                            aria-label={`Role for ${member.fullName}`}
                            value={member.roles[0]?.id ?? ''}
                            onChange={(e) =>
                              updateMembershipMutation.mutate({
                                membershipId: member.membershipId,
                                patch: { roleId: e.target.value },
                              })
                            }
                          >
                            {rolesList
                              .filter((r) => r.code !== 'business_owner')
                              .map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.name}
                                </option>
                              ))}
                          </Select>
                        </div>
                      )}
                      {(member.assignedWarehouseName || member.designation) && (
                        <p className="text-[11px] text-ink-muted mt-1">
                          {[member.designation, member.assignedWarehouseName].filter(Boolean).join(' • ')}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={member.hasAuthAccount ? 'success' : 'warning'}>
                          {member.hasAuthAccount ? 'Login Ready' : 'Not Linked'}
                        </Badge>
                        {member.mustChangePassword && (
                          <Badge variant="warning">Temp Password</Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StatusBadge status={member.isActive ? 'active' : 'inactive'} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap relative">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          title="View Details"
                          onClick={() => {
                            setOpenMenuId(null);
                            setViewTarget(member);
                          }}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        {!member.isOwner && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Edit Employee"
                              onClick={() => {
                                setOpenMenuId(null);
                                setEditTarget(member);
                                setEditForm({
                                  fullName: member.fullName,
                                  phone: member.phone ?? '',
                                  department: member.department ?? '',
                                  designation: member.designation ?? '',
                                  roleId: member.roles[0]?.id ?? '',
                                  assignedWarehouseId: member.assignedWarehouseId ?? '',
                                });
                              }}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </Button>
                            {isOwner && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setResetMode('auto');
                                  setResetPasswordVal('');
                                  setResetConfirmVal('');
                                  setResetError('');
                                  setResetTarget(member);
                                }}
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                <span className="hidden xl:inline">Reset Password</span>
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              title="More actions"
                              onClick={() =>
                                setOpenMenuId((cur) =>
                                  cur === member.membershipId ? null : member.membershipId,
                                )
                              }
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>

                      {openMenuId === member.membershipId && !member.isOwner && (
                        <div className="absolute right-4 top-11 z-20 w-48 rounded-md bg-surface-elevated border border-line shadow-modal py-1 text-left">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              updateMembershipMutation.mutate({
                                membershipId: member.membershipId,
                                patch: { isActive: !member.isActive },
                              });
                            }}
                            className="w-full px-3 py-2 text-xs hover:bg-surface-subtle flex items-center gap-2 text-ink"
                          >
                            {member.isActive ? (
                              <>
                                <UserX className="h-3.5 w-3.5 text-status-errorText" />
                                <span>Deactivate Access</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5 text-status-successText" />
                                <span>Reactivate Access</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add Employee Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add Employee &amp; Login Account"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-md bg-status-errorBg border border-status-errorBorder text-xs text-status-errorText">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Full Name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Ravi Kumar"
            />
            <Input
              label="Login Email Address"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ravi@yourstore.in"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Phone Number"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98765 43210"
            />
            <Input
              label="Designation"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              placeholder="e.g. Stock Manager"
            />
            <Input
              label="Department"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="e.g. Warehouse"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Assigned Role"
              required
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
            >
              {rolesList
                .filter((r) => r.code !== 'business_owner')
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
            </Select>
            <Select
              label="Assigned Warehouse (Optional)"
              value={assignedWarehouseId}
              onChange={(e) => setAssignedWarehouseId(e.target.value)}
            >
              <option value="">All Organization Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.code})
                </option>
              ))}
            </Select>
          </div>

          <div className="border border-line rounded-md p-3.5 bg-surface-bg space-y-3">
            <p className="text-xs font-semibold text-ink">Initial Account Password Setup</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                {
                  id: 'auto',
                  label: 'Generate Temp Password',
                  desc: 'Secure random one-time password',
                },
                {
                  id: 'manual',
                  label: 'Set Manual Password',
                  desc: 'Enter custom temporary password',
                },
                {
                  id: 'invite',
                  label: 'Email Invite Only',
                  desc: 'Link existing or send invite',
                },
              ].map((opt) => (
                <label
                  key={opt.id}
                  className={`p-2.5 rounded-md border text-xs cursor-pointer transition-colors ${
                    passwordMode === opt.id
                      ? 'border-brand bg-brand-light text-ink'
                      : 'border-line bg-surface text-ink-secondary hover:bg-surface-subtle'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-medium text-ink">
                    <input
                      type="radio"
                      name="passwordMode"
                      checked={passwordMode === opt.id}
                      onChange={() => setPasswordMode(opt.id as typeof passwordMode)}
                    />
                    <span>{opt.label}</span>
                  </div>
                  <p className="text-[11px] text-ink-muted mt-0.5 pl-5">{opt.desc}</p>
                </label>
              ))}
            </div>

            {passwordMode === 'manual' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <Input
                  label="Initial Temporary Password"
                  type="password"
                  required
                  value={initialPassword}
                  onChange={(e) => setInitialPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                />
                <Input
                  label="Confirm Password"
                  type="password"
                  required
                  value={confirmInitialPassword}
                  onChange={(e) => setConfirmInitialPassword(e.target.value)}
                  placeholder="Re-enter temporary password"
                />
              </div>
            )}

            <p className="text-[11px] text-ink-secondary">
              An Employee ID (e.g. EMP-0003) is assigned automatically. When a temporary password
              is provisioned, it is displayed once and required to be changed on first sign-in.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={inviteMutation.isPending}>
              Create Employee
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Employee Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={editTarget ? `Edit Employee (${editTarget.employeeCode || editTarget.fullName})` : 'Edit Employee'}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!editTarget) return;
            updateMembershipMutation.mutate({
              membershipId: editTarget.membershipId,
              patch: {
                fullName: editForm.fullName.trim(),
                phone: editForm.phone.trim() || null,
                department: editForm.department.trim() || null,
                designation: editForm.designation.trim() || null,
                roleId: editForm.roleId,
                assignedWarehouseId: editForm.assignedWarehouseId || null,
              },
            });
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Full Name"
              required
              value={editForm.fullName}
              onChange={(e) => setEditForm((p) => ({ ...p, fullName: e.target.value }))}
            />
            <Input
              label="Phone Number"
              value={editForm.phone}
              onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Designation"
              value={editForm.designation}
              onChange={(e) => setEditForm((p) => ({ ...p, designation: e.target.value }))}
            />
            <Input
              label="Department"
              value={editForm.department}
              onChange={(e) => setEditForm((p) => ({ ...p, department: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Role"
              required
              value={editForm.roleId}
              onChange={(e) => setEditForm((p) => ({ ...p, roleId: e.target.value }))}
            >
              {rolesList
                .filter((r) => r.code !== 'business_owner')
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
            </Select>
            <Select
              label="Assigned Warehouse"
              value={editForm.assignedWarehouseId}
              onChange={(e) => setEditForm((p) => ({ ...p, assignedWarehouseId: e.target.value }))}
            >
              <option value="">All Organization Warehouses</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({w.code})
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={updateMembershipMutation.isPending}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reset Employee Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={resetTarget ? `Reset Password — ${resetTarget.fullName}` : 'Reset Password'}
      >
        <form onSubmit={handleResetSubmit} className="space-y-4">
          {resetError && (
            <div className="p-3 rounded-md bg-status-errorBg border border-status-errorBorder text-xs text-status-errorText">
              {resetError}
            </div>
          )}

          <div className="p-3 rounded-md bg-surface-bg border border-line text-xs text-ink-secondary">
            Issuing a temporary password updates the Supabase Auth login for{' '}
            <strong className="text-ink">{resetTarget?.email}</strong> and requires them to set a
            new personal password immediately upon signing in.
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label
              className={`p-2.5 rounded-md border text-xs cursor-pointer ${
                resetMode === 'auto'
                  ? 'border-brand bg-brand-light text-ink'
                  : 'border-line bg-surface text-ink-secondary'
              }`}
            >
              <div className="flex items-center gap-2 font-medium text-ink">
                <input
                  type="radio"
                  name="resetMode"
                  checked={resetMode === 'auto'}
                  onChange={() => setResetMode('auto')}
                />
                <span>Generate Random</span>
              </div>
            </label>
            <label
              className={`p-2.5 rounded-md border text-xs cursor-pointer ${
                resetMode === 'manual'
                  ? 'border-brand bg-brand-light text-ink'
                  : 'border-line bg-surface text-ink-secondary'
              }`}
            >
              <div className="flex items-center gap-2 font-medium text-ink">
                <input
                  type="radio"
                  name="resetMode"
                  checked={resetMode === 'manual'}
                  onChange={() => setResetMode('manual')}
                />
                <span>Enter Manually</span>
              </div>
            </label>
          </div>

          {resetMode === 'manual' && (
            <div className="space-y-3">
              <Input
                label="New Temporary Password"
                type="password"
                required
                value={resetPasswordVal}
                onChange={(e) => setResetPasswordVal(e.target.value)}
                placeholder="Minimum 8 characters"
              />
              <Input
                label="Confirm Temporary Password"
                type="password"
                required
                value={resetConfirmVal}
                onChange={(e) => setResetConfirmVal(e.target.value)}
                placeholder="Re-enter password"
              />
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResetTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={resetPasswordMutation.isPending}>
              Issue Temporary Password
            </Button>
          </div>
        </form>
      </Modal>

      {/* View Employee Modal */}
      <Modal
        open={Boolean(viewTarget)}
        onClose={() => setViewTarget(null)}
        title={viewTarget ? `${viewTarget.fullName} (${viewTarget.employeeCode || 'Staff'})` : 'Employee Details'}
      >
        {viewTarget && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 bg-surface-bg border border-line rounded-md p-3.5 text-xs">
              <div>
                <p className="text-ink-muted">Employee ID</p>
                <p className="font-mono font-semibold text-ink">{viewTarget.employeeCode || '—'}</p>
              </div>
              <div>
                <p className="text-ink-muted">Role</p>
                <p className="font-medium text-ink">{viewTarget.roles[0]?.name || '—'}</p>
              </div>
              <div>
                <p className="text-ink-muted">Email</p>
                <p className="text-ink">{viewTarget.email}</p>
              </div>
              <div>
                <p className="text-ink-muted">Phone</p>
                <p className="text-ink">{viewTarget.phone || '—'}</p>
              </div>
              <div>
                <p className="text-ink-muted">Designation / Dept</p>
                <p className="text-ink">
                  {[viewTarget.designation, viewTarget.department].filter(Boolean).join(' • ') || '—'}
                </p>
              </div>
              <div>
                <p className="text-ink-muted">Assigned Warehouse</p>
                <p className="text-ink">{viewTarget.assignedWarehouseName || 'All Warehouses'}</p>
              </div>
              <div>
                <p className="text-ink-muted">Joined</p>
                <p className="text-ink">{formatDate(viewTarget.joinedAt)}</p>
              </div>
              <div>
                <p className="text-ink-muted">Last Temp Reset</p>
                <p className="text-ink">
                  {viewTarget.lastPasswordResetAt ? formatDate(viewTarget.lastPasswordResetAt) : '—'}
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => setViewTarget(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* One-Time Temporary Credentials Modal */}
      <Modal
        open={Boolean(credentialsModal)}
        onClose={() => setCredentialsModal(null)}
        title={credentialsModal?.title || 'Employee Credentials'}
      >
        {credentialsModal && (
          <div className="space-y-4">
            <div className="p-3 rounded-md bg-status-warningBg border border-status-warningBorder flex items-start gap-2.5 text-xs text-status-warningText">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={1.75} />
              <span>
                {credentialsModal.temporaryPassword
                  ? 'Save or share these credentials now. For security, this temporary password will never be displayed again.'
                  : 'This user already holds an active LedgerFlow login account and can sign in using their existing password.'}
              </span>
            </div>

            <div className="p-4 rounded-md bg-surface-bg border border-line space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-secondary">Employee</span>
                <span className="font-medium text-ink">{credentialsModal.fullName}</span>
              </div>
              {credentialsModal.employeeCode && (
                <div className="flex justify-between">
                  <span className="text-ink-secondary">Employee ID</span>
                  <span className="font-mono font-semibold text-ink">
                    {credentialsModal.employeeCode}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-ink-secondary">Login Email</span>
                <span className="font-mono text-ink">{credentialsModal.email}</span>
              </div>
              {credentialsModal.temporaryPassword && (
                <div className="flex justify-between items-center pt-2 border-t border-line">
                  <span className="text-ink-secondary">Temporary Password</span>
                  <span className="font-mono font-semibold px-2 py-0.5 rounded bg-surface border border-line-strong text-ink select-all">
                    {credentialsModal.temporaryPassword}
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              {credentialsModal.temporaryPassword && (
                <Button variant="secondary" onClick={copyCredentials}>
                  {copied ? <Check className="h-4 w-4 text-status-successText" /> : <Copy className="h-4 w-4" />}
                  {copied ? 'Copied' : 'Copy Credentials'}
                </Button>
              )}
              <Button onClick={() => setCredentialsModal(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
