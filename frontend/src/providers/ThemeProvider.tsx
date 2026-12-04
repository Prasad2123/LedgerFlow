import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { apiClient } from '../services/apiClient';
import { useAuth } from './AuthProvider';

export type ThemeMode = 'light' | 'dark';

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
}

const STORAGE_KEY = 'ledgerflow_theme';

const ThemeContext = createContext<ThemeContextValue | null>(null);

function normalizeTheme(val: unknown): ThemeMode {
  return val === 'dark' ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, activeOrg } = useAuth();
  const activeOrganizationId = activeOrg?.organizationId ?? null;
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return normalizeTheme(saved);
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  // Sync user preference from backend when authenticated and org is resolved
  useEffect(() => {
    if (!isAuthenticated || !activeOrganizationId) return;
    let active = true;
    apiClient
      .get<{ theme?: string }>('/organizations/preferences')
      .then((res) => {
        if (!active) return;
        if (res?.theme === 'light' || res?.theme === 'dark') {
          setThemeState(res.theme);
        }
      })
      .catch(() => {
        // fallback cleanly to localStorage
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, activeOrganizationId]);

  const setTheme = (next: ThemeMode) => {
    const normalized = normalizeTheme(next);
    setThemeState(normalized);
    try {
      localStorage.setItem(STORAGE_KEY, normalized);
    } catch {
      // ignore
    }
    if (isAuthenticated && activeOrganizationId) {
      apiClient.put('/organizations/preferences', { theme: normalized }).catch(() => {
        // non-blocking persistence
      });
    }
  };

  const value = useMemo(
    () => ({ theme, resolvedTheme: theme, setTheme }),
    [theme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
