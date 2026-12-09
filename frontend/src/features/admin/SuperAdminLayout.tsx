import {
  Activity,
  Building2,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PieChart,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LedgerFlowLogo } from '../../components/ui/Logo';
import { lockBodyScroll } from '../../components/ui/Modal';
import { useAuth } from '../../providers/AuthProvider';
import { useTheme } from '../../providers/ThemeProvider';

const ADMIN_NAV = [
  { label: 'Overview', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Profit & Revenue', to: '/admin/profit-share', icon: PieChart, end: false },
  { label: 'Business Owners', to: '/admin/owners', icon: Building2, end: false },
  { label: 'Platform Activity', to: '/admin/activity', icon: Activity, end: false },
];

export function SuperAdminLayout() {
  const { data, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    return lockBodyScroll();
  }, [mobileOpen]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const sidebar = (
    <div className="flex flex-col h-full bg-surface border-r border-line">
      <div className="h-16 px-4 flex items-center justify-between border-b border-line shrink-0">
        <LedgerFlowLogo size="sm" showText subtitle="Platform Admin" />
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-md text-ink-secondary hover:bg-surface-subtle"
          aria-label="Close admin sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="px-4 py-3 border-b border-line bg-surface-subtle/60">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-brand-light text-brand text-[11px] font-semibold uppercase tracking-wider">
          <Shield className="h-3.5 w-3.5" />
          Super Admin · Bird’s-Eye
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Super Admin Navigation">
        {ADMIN_NAV.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-brand text-brand-on'
                    : 'text-ink-secondary hover:text-ink hover:bg-surface-subtle'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-line space-y-2 shrink-0">
        <div className="px-2 py-1 text-xs">
          <p className="font-semibold text-ink truncate">{data?.user.fullName}</p>
          <p className="text-ink-secondary truncate">{data?.user.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium text-status-errorText hover:bg-status-errorBg transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface-bg flex">
      <aside className="hidden lg:block w-[240px] shrink-0 z-20">
        <div className="sticky top-0 h-screen">{sidebar}</div>
      </aside>

      {mobileOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[100] lg:hidden flex">
            <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
            <div className="relative w-[260px] max-w-full h-full z-10">{sidebar}</div>
          </div>,
          document.body,
        )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-surface border-b border-line px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-ink-secondary hover:bg-surface-subtle"
              aria-label="Open admin menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold text-ink">
              LedgerFlow Platform Console
            </span>
          </div>

          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="h-9 px-3 rounded-md border border-line bg-surface text-xs font-medium text-ink-secondary hover:text-ink inline-flex items-center gap-1.5"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
