import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiClient, ApiClientError, setApiOrganizationId } from '../services/apiClient';
import type { AuthMeData, OrganizationMembershipSummary } from '../types/api';

interface AuthConfigResponse {
  emailVerificationRequired: boolean;
  authProvider: string;
}

interface AuthContextValue {
  isLoading: boolean;
  isAuthenticated: boolean;
  isSuperAdmin: boolean;
  sessionExpired: boolean;
  serviceUnavailable: boolean;
  emailVerificationRequired: boolean;
  data: AuthMeData | null;
  activeOrg: OrganizationMembershipSummary | null;
  hasPermission: (permission: string) => boolean;
  refreshSession: () => Promise<void>;
  switchOrganization: (organizationId: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [data, setData] = useState<AuthMeData | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [serviceUnavailable, setServiceUnavailable] = useState(false);
  const [emailVerificationRequired, setEmailVerificationRequired] = useState(
    !import.meta.env.DEV,
  );
  const inFlightRefresh = useRef<Promise<void> | null>(null);

  const refreshSession = useCallback(async () => {
    if (inFlightRefresh.current) {
      return inFlightRefresh.current;
    }

    const task = (async () => {
      setIsLoading(true);
      setServiceUnavailable(false);
      try {
        const me = await apiClient.get<AuthMeData>('/auth/me');
        setApiOrganizationId(me.activeOrganizationId);
        setData(me);
        setSessionExpired(false);
      } catch (err) {
        if (err instanceof ApiClientError) {
          if (err.status === 401) {
            setData(null);
            setApiOrganizationId(null);
          } else if (err.status === 503) {
            setServiceUnavailable(true);
            setData(null);
          } else {
            setData(null);
          }
        } else {
          setData(null);
        }
      } finally {
        setIsLoading(false);
        inFlightRefresh.current = null;
      }
    })();

    inFlightRefresh.current = task;
    return task;
  }, []);

  useEffect(() => {
    apiClient
      .get<AuthConfigResponse>('/auth/config')
      .then((cfg) => {
        setEmailVerificationRequired(Boolean(cfg.emailVerificationRequired));
      })
      .catch(() => undefined);

    void refreshSession();
  }, [refreshSession]);

  const switchOrganization = useCallback(
    async (organizationId: string) => {
      await apiClient.post('/auth/switch-organization', { organizationId });
      setApiOrganizationId(organizationId);
      await refreshSession();
    },
    [refreshSession],
  );

  const logout = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout');
    } finally {
      setApiOrganizationId(null);
      setData(null);
      setSessionExpired(false);
    }
  }, []);

  const hasPermission = useCallback(
    (permission: string): boolean => {
      if (!data) return false;
      const membership = data.memberships.find((m) => m.organizationId === data.activeOrganizationId);
      if (membership?.isOwner) return true;
      return data.permissions.includes(permission);
    },
    [data],
  );

  const activeOrg =
    data?.memberships.find((m) => m.organizationId === data.activeOrganizationId) ?? null;
  const isSuperAdmin =
    data?.role === 'SUPER_ADMIN' || data?.user?.role === 'SUPER_ADMIN';

  return (
    <AuthContext.Provider
      value={{
        isLoading,
        isAuthenticated: Boolean(data?.user),
        isSuperAdmin,
        sessionExpired,
        serviceUnavailable,
        emailVerificationRequired,
        data,
        activeOrg,
        hasPermission,
        refreshSession,
        switchOrganization,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
