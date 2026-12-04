import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';

interface PermissionItem {
  id: string;
  code: string;
  name: string;
  module: string;
}

interface RoleItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  permissions: string[];
}

export function RolesPermissionsPage() {
  const { activeOrg } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const rolesQ = useQuery({
    queryKey: ['roles-perms', activeOrg?.organizationId],
    queryFn: () =>
      apiClient.get<{ permissions: PermissionItem[]; roles: RoleItem[] }>('/organizations/roles'),
  });

  const [selectedRoleId, setSelectedRoleId] = useState<string>('');
  const [draftPerms, setDraftPerms] = useState<string[] | null>(null);

  const roles = rolesQ.data?.roles ?? [];
  const permissions = rolesQ.data?.permissions ?? [];
  const activeRole = roles.find((r) => r.id === selectedRoleId) ?? roles[0];
  const currentPerms = draftPerms ?? activeRole?.permissions ?? [];

  const saveMutation = useMutation({
    mutationFn: () =>
      apiClient.put(`/organizations/roles/${activeRole?.id}/permissions`, {
        permissions: currentPerms,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['roles-perms'] });
      setDraftPerms(null);
      showToast('success', 'Role permissions updated');
    },
    onError: (err) => {
      showToast('error', 'Failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const togglePerm = (code: string) => {
    if (!activeRole || activeRole.code === 'business_owner') return;
    const next = currentPerms.includes(code)
      ? currentPerms.filter((p) => p !== code)
      : [...currentPerms, code];
    setDraftPerms(next);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Roles &amp; Permissions"
        subtitle="Configure granular module permissions per staff role"
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="p-3 space-y-1 h-fit">
          {roles.map((role) => (
            <button
              key={role.id}
              type="button"
              onClick={() => {
                setSelectedRoleId(role.id);
                setDraftPerms(null);
              }}
              className={`w-full text-left px-3 py-2.5 rounded-md transition-colors ${
                activeRole?.id === role.id
                  ? 'bg-brand text-brand-on'
                  : 'text-ink hover:bg-surface-bg'
              }`}
            >
              <p className="text-sm font-medium">{role.name}</p>
              <p
                className={`text-xs ${
                  activeRole?.id === role.id ? 'text-brand-on/80' : 'text-ink-secondary'
                }`}
              >
                {role.permissions.length} permissions
              </p>
            </button>
          ))}
        </Card>

        {activeRole && (
          <Card className="lg:col-span-2 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <h2 className="text-base font-semibold text-ink">{activeRole.name}</h2>
                <p className="text-xs text-ink-secondary">{activeRole.description}</p>
              </div>
              {activeRole.code !== 'business_owner' && (
                <Button
                  size="sm"
                  onClick={() => saveMutation.mutate()}
                  isLoading={saveMutation.isPending}
                >
                  Save Permissions
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {permissions.map((perm) => {
                const checked = currentPerms.includes(perm.code);
                return (
                  <label
                    key={perm.id}
                    className={`flex items-start gap-2.5 p-2.5 rounded border border-line ${
                      activeRole.code === 'business_owner'
                        ? 'opacity-70 cursor-not-allowed bg-surface-bg'
                        : 'cursor-pointer hover:bg-surface-bg'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={activeRole.code === 'business_owner'}
                      onChange={() => togglePerm(perm.code)}
                      className="mt-0.5"
                    />
                    <div>
                      <p className="text-xs font-medium text-ink">{perm.name}</p>
                      <p className="text-[11px] text-ink-secondary">{perm.code}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
