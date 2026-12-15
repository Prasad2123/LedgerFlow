import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import {
  ArrowLeftRight,
  Banknote,
  BarChart3,
  Bell,
  BellRing,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  CalendarClock,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileBadge,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Globe,
  Hash,
  History,
  Landmark,
  LayoutDashboard,
  ListTree,
  Lock,
  LogOut,
  Menu,
  Merge,
  Moon,
  Package,
  Palette,
  PenTool,
  PlusCircle,
  QrCode,
  Receipt,
  Repeat,
  RotateCcw,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  Sliders,
  Store,
  Sun,
  Tags,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
  WifiOff,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { LedgerFlowLogo } from '../components/ui/Logo';
import { lockBodyScroll } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
import { useAuth } from '../providers/AuthProvider';
import { useTheme } from '../providers/ThemeProvider';
import { useToast } from '../providers/ToastProvider';
import { apiClient } from '../services/apiClient';
import { formatCurrency, formatSellingPrice } from '../utils/format';

interface NavChild {
  label: string;
  to: string;
  permission?: string;
  icon: React.ElementType;
}

interface NavGroup {
  label: string;
  permission?: string;
  to?: string;
  icon: React.ElementType;
  children?: NavChild[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Dashboard',
    to: '/dashboard',
    permission: 'dashboard:view',
    icon: LayoutDashboard,
  },
  {
    label: 'Sales',
    icon: FileText,
    children: [
      { label: 'Counter POS', to: '/sales/pos', permission: 'sales:create', icon: Store },
      { label: 'Create Invoice', to: '/sales/new', permission: 'sales:create', icon: FilePlus2 },
      { label: 'Proforma Bills', to: '/sales/proforma', permission: 'sales:view', icon: FileSpreadsheet },
      { label: 'Dispatch Challans', to: '/sales/challans', permission: 'sales:view', icon: Truck },
      { label: 'Quotations', to: '/sales/quotations', permission: 'quotations:manage', icon: FileSpreadsheet },
      { label: 'Sales Orders', to: '/sales/orders', permission: 'sales_orders:manage', icon: ClipboardList },
      { label: 'All Invoices', to: '/sales/invoices', permission: 'sales:view', icon: FileText },
      { label: 'Auto-Billing', to: '/sales/auto-billing', permission: 'sales:create', icon: Repeat },
      { label: 'Export Billing', to: '/sales/export', permission: 'sales:view', icon: Globe },
      { label: 'Job Work Orders', to: '/sales/job-work', permission: 'sales:view', icon: Briefcase },
      { label: 'Sales Adjustments', to: '/sales/adjustments', permission: 'sales:view', icon: FileBadge },
      { label: 'Returns & Credits', to: '/sales/returns', permission: 'sales_returns:manage', icon: RotateCcw },
      { label: 'Customer Receipts & Refunds', to: '/sales/receipts-refunds', permission: 'payments:manage', icon: Wallet },
      { label: 'Price Lists', to: '/sales/price-lists', permission: 'customers:manage', icon: Tags },
      { label: 'E-Invoice Hub', to: '/sales/e-invoice', permission: 'sales:view', icon: QrCode },
    ],
  },
  {
    label: 'Purchases',
    icon: ShoppingBag,
    children: [
      { label: 'Purchase Orders', to: '/purchases/orders', permission: 'purchases:manage', icon: ClipboardList },
      { label: 'Goods Receipts', to: '/purchases/receipts', permission: 'purchases:manage', icon: FileCheck2 },
      { label: 'Purchase Bills', to: '/purchases', permission: 'purchases:manage', icon: ShoppingBag },
      { label: 'New Purchase Bill', to: '/purchases/new', permission: 'purchases:manage', icon: PlusCircle },
      { label: 'Supplier Payouts', to: '/purchases/payouts', permission: 'payments:manage', icon: Banknote },
      { label: 'Supplier Refunds', to: '/purchases/refunds', permission: 'payments:manage', icon: RotateCcw },
      { label: 'Returns & Debits', to: '/purchases/returns', permission: 'purchase_returns:manage', icon: RotateCcw },
    ],
  },
  {
    label: 'Inventory',
    icon: Boxes,
    children: [
      { label: 'Products & Variants', to: '/inventory/products', permission: 'products:view', icon: Package },
      { label: 'Categories & Units', to: '/inventory/categories', permission: 'products:view', icon: Tags },
      { label: 'Warehouses', to: '/inventory/warehouses', permission: 'inventory:view', icon: Warehouse },
      { label: 'Stock Transfers', to: '/inventory/transfers', permission: 'inventory:view', icon: ArrowLeftRight },
      { label: 'Batches & Expiry', to: '/inventory/batches', permission: 'inventory:view', icon: CalendarClock },
      { label: 'Stock Counts', to: '/inventory/stock-counts', permission: 'inventory:view', icon: ClipboardCheck },
      { label: 'Stock Overview', to: '/inventory/stock', permission: 'inventory:view', icon: Boxes },
      { label: 'Stock History', to: '/inventory/history', permission: 'inventory:view', icon: History },
    ],
  },
  {
    label: 'Compliance & Dispatch',
    icon: Shield,
    children: [
      { label: 'E-Way Dispatch', to: '/compliance/eway-dispatch', permission: 'sales:view', icon: Truck },
      { label: 'GST Compliance', to: '/compliance/gst', permission: 'reports:view', icon: FileCheck2 },
    ],
  },
  {
    label: 'Contacts',
    icon: Users,
    children: [
      { label: 'Customers', to: '/contacts/customers', permission: 'customers:manage', icon: UserCheck },
      { label: 'Suppliers', to: '/contacts/suppliers', permission: 'suppliers:manage', icon: Truck },
    ],
  },
  {
    label: 'Books & Accounting',
    icon: CreditCard,
    children: [
      { label: 'Party & Cash Ledgers', to: '/books/ledgers', permission: 'reports:view', icon: BookOpen },
      { label: 'Payments', to: '/payments', permission: 'payments:manage', icon: CreditCard },
      { label: 'Bank Accounts', to: '/books/bank-accounts', permission: 'payments:manage', icon: Landmark },
      { label: 'Account Directory', to: '/books/accounts', permission: 'reports:view', icon: ListTree },
      { label: 'Journal Vouchers', to: '/books/journals', permission: 'expenses:manage', icon: FileText },
      { label: 'Expenses', to: '/finance/expenses', permission: 'expenses:manage', icon: Receipt },
      { label: 'Ageing & Overdue', to: '/finance/ageing', permission: 'reports:view', icon: CalendarClock },
      { label: 'Period Lock', to: '/books/period-lock', permission: 'settings:manage', icon: Lock },
      { label: 'Approvals Queue', to: '/approvals', permission: 'approvals:manage', icon: CheckSquare },
      { label: 'Notifications', to: '/notifications', icon: Bell },
    ],
  },
  {
    label: 'Reports',
    icon: BarChart3,
    children: [
      { label: 'Reports Center', to: '/reports', permission: 'reports:view', icon: BarChart3 },
      { label: 'Financial Statements', to: '/reports/financial-statements', permission: 'reports:view', icon: BookOpen },
      { label: 'Tax & GST Summary', to: '/reports/tax', permission: 'reports:view', icon: FileText },
      { label: 'Stock & Valuation', to: '/reports/stock', permission: 'reports:view', icon: Boxes },
      { label: 'Purchases & Payments', to: '/reports/payments', permission: 'reports:view', icon: CreditCard },
    ],
  },
  {
    label: 'Team',
    icon: Shield,
    children: [
      { label: 'Staff', to: '/team/staff', permission: 'staff:manage', icon: Users },
      { label: 'Roles & Permissions', to: '/team/roles', permission: 'staff:manage', icon: Shield },
    ],
  },
  {
    label: 'Settings',
    icon: Settings,
    children: [
      { label: 'Business Profile', to: '/settings/profile', permission: 'settings:manage', icon: Building2 },
      { label: 'Invoice & Operations', to: '/settings/invoice', permission: 'settings:manage', icon: FileText },
      { label: 'Document Designer', to: '/settings/document-designer', permission: 'settings:manage', icon: Palette },
      { label: 'Authorized Signatory', to: '/settings/signatory', permission: 'settings:manage', icon: PenTool },
      { label: 'Numbering & Series', to: '/settings/numbering', permission: 'settings:manage', icon: Hash },
      { label: 'Module Preferences', to: '/settings/modules', permission: 'settings:manage', icon: Sliders },
      { label: 'Payment Follow-ups', to: '/settings/followups', permission: 'settings:manage', icon: BellRing },
      { label: 'Data Import Wizard', to: '/settings/import', permission: 'settings:manage', icon: Upload },
      { label: 'Data Cleanup', to: '/settings/cleanup', permission: 'settings:manage', icon: Merge },
      { label: 'Trash & Recovery', to: '/settings/trash', permission: 'settings:manage', icon: Trash2 },
      { label: 'Preferences', to: '/settings/preferences', permission: 'settings:manage', icon: Settings },
    ],
  },
];

interface GlobalSearchResult {
  products: Array<{ id: string; name: string; sku: string; selling_price: string }>;
  customers: Array<{ id: string; name: string; phone: string | null }>;
  suppliers: Array<{ id: string; name: string; phone: string | null }>;
  invoices: Array<{ id: string; invoice_number: string; customer_name_snapshot: string; grand_total: string }>;
  purchases: Array<{ id: string; purchase_number: string; supplier_name_snapshot: string; grand_total: string }>;
}

interface NotificationListResponse {
  unreadCount: number;
  items: Array<{
    id: string;
    eventType: string;
    title: string;
    message: string;
    entityType: string | null;
    entityId: string | null;
    isRead: boolean;
    createdAt: string;
  }>;
}

export function AppLayout() {
  const { data, activeOrg, hasPermission, switchOrganization, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();

  useRealtimeSync(activeOrg?.organizationId, Boolean(activeOrg?.organizationId));

  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    Sales: true,
    Purchases: true,
    Inventory: true,
    Contacts: false,
    'Compliance & Dispatch': false,
    'Books & Accounting': true,
    Reports: false,
    Team: false,
    Settings: false,
  });
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  // Global search state with 250ms debounce to avoid redundant API calls while typing
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(searchQuery.trim()), 250);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  // Notification popover state
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    return lockBodyScroll();
  }, [mobileOpen]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const searchResults = useQuery({
    queryKey: ['global-search', debouncedSearch],
    queryFn: () =>
      apiClient.get<GlobalSearchResult>(`/dashboard/search?q=${encodeURIComponent(debouncedSearch)}`),
    enabled: debouncedSearch.length >= 2 && hasPermission('dashboard:view'),
    staleTime: 10_000,
  });

  const notificationsQuery = useQuery({
    queryKey: ['notifications-bell', activeOrg?.organizationId],
    queryFn: () => apiClient.get<NotificationListResponse>('/notifications?limit=8'),
    enabled: Boolean(activeOrg?.organizationId),
    refetchInterval: 60_000,
  });

  const toggleGroup = (label: string) => {
    setOpenGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  };

  const handleOrgSwitch = async (orgId: string) => {
    try {
      await switchOrganization(orgId);
      await qc.invalidateQueries();
      showToast('success', 'Business workspace switched');
      navigate('/dashboard');
    } catch {
      showToast('error', 'Unable to switch business');
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  const ThemeIcon = theme === 'dark' ? Sun : Moon;
  const themeLabel = theme === 'dark' ? 'Light' : 'Dark';
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;

  const visibleGroups = NAV_GROUPS.map((group) => {
    if (group.to) {
      if (group.permission && !hasPermission(group.permission)) return null;
      return group;
    }
    const visibleChildren = (group.children ?? []).filter(
      (c) => !c.permission || hasPermission(c.permission),
    );
    if (visibleChildren.length === 0) return null;
    return { ...group, children: visibleChildren };
  }).filter(Boolean) as NavGroup[];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-surface border-r border-line">
      <div className="h-16 px-4 border-b border-line flex items-center justify-between shrink-0">
        <Link to="/dashboard" className="min-w-0">
          <LedgerFlowLogo
            size="sm"
            showText={!sidebarCollapsed}
            subtitle={activeOrg?.organizationName || 'Workspace'}
          />
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden text-ink-secondary hover:text-ink p-1"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
        {visibleGroups.map((group) => {
          const GroupIcon = group.icon;
          if (group.to) {
            return (
              <NavLink
                key={group.label}
                to={group.to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-brand text-brand-on'
                      : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                  }`
                }
              >
                <GroupIcon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {!sidebarCollapsed && <span>{group.label}</span>}
              </NavLink>
            );
          }

          const isExpanded = openGroups[group.label] ?? false;

          return (
            <div key={group.label} className="pt-1">
              <button
                type="button"
                onClick={() => toggleGroup(group.label)}
                className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-ink-secondary hover:text-ink"
              >
                <span className="flex items-center gap-2">
                  <GroupIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  {!sidebarCollapsed && <span>{group.label}</span>}
                </span>
                {!sidebarCollapsed &&
                  (isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ))}
              </button>
              {isExpanded && !sidebarCollapsed && (
                <div className="mt-0.5 space-y-0.5 pl-2">
                  {group.children?.map((child) => {
                    const ChildIcon = child.icon;
                    return (
                      <NavLink
                        key={child.to}
                        to={child.to}
                        end={child.to === '/purchases'}
                        onClick={() => setMobileOpen(false)}
                        className={({ isActive }) =>
                          `flex items-center gap-2.5 px-3 py-1.5 rounded-md text-sm transition-colors ${
                            isActive
                              ? 'bg-brand-light text-brand font-medium'
                              : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                          }`
                        }
                      >
                        <ChildIcon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                        <span className="truncate">{child.label}</span>
                      </NavLink>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="p-3 border-t border-line shrink-0">
        {!sidebarCollapsed && (
          <Link
            to="/onboarding?mode=new"
            className="block text-xs font-medium text-brand hover:underline mb-2 px-2"
          >
            + Add another business
          </Link>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium text-ink-secondary hover:bg-status-errorBg hover:text-status-errorText transition-colors"
        >
          <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          {!sidebarCollapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface-bg flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-150 no-print z-20 ${
          sidebarCollapsed ? 'w-16' : 'w-[260px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Sidebar Drawer rendered via Portal */}
      {mobileOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[100] lg:hidden flex no-print">
            <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
            <div className="relative w-[268px] max-w-full h-full z-10">{sidebarContent}</div>
          </div>,
          document.body,
        )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-surface border-b border-line px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30 no-print">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-ink-secondary hover:bg-surface-subtle"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="hidden lg:inline-flex p-1.5 rounded-md text-ink-secondary hover:bg-surface-subtle"
              aria-label="Toggle sidebar"
            >
              <Menu className="h-4 w-4" />
            </button>

            {data && data.memberships.length > 0 && (
              <div className="w-[180px] sm:w-[235px]">
                <Select
                  id="org-switcher"
                  size="sm"
                  searchable={data.memberships.length > 4}
                  aria-label="Active Business"
                  value={data.activeOrganizationId ?? ''}
                  onChange={(e) => handleOrgSwitch(e.target.value)}
                  addNewLabel="Add New Business"
                  onAddNew={
                    activeOrg?.isOwner
                      ? () => navigate('/onboarding?mode=new')
                      : undefined
                  }
                >
                  {data.memberships.map((m) => (
                    <option key={m.organizationId} value={m.organizationId}>
                      {m.organizationName}
                    </option>
                  ))}
                </Select>
              </div>
            )}

            {/* Global Search */}
            {hasPermission('dashboard:view') && (
              <div ref={searchRef} className="relative hidden md:block flex-1 max-w-sm">
                <Search
                  className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  placeholder="Search products, invoices, parties..."
                  className="w-full h-8 pl-8 pr-3 rounded-md border border-line-strong bg-surface-bg text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
                />
                {searchOpen && searchQuery.trim().length >= 2 && (
                  <div className="absolute left-0 right-0 mt-1 bg-surface border border-line rounded-lg shadow-modal max-h-80 overflow-y-auto z-50 p-2 text-xs">
                    {searchResults.isLoading ? (
                      <p className="p-2 text-ink-secondary">Searching...</p>
                    ) : !searchResults.data ||
                      (searchResults.data.products.length === 0 &&
                        searchResults.data.customers.length === 0 &&
                        searchResults.data.invoices.length === 0 &&
                        searchResults.data.suppliers.length === 0 &&
                        searchResults.data.purchases.length === 0) ? (
                      <p className="p-2 text-ink-secondary">No matching records</p>
                    ) : (
                      <div className="space-y-2">
                        {searchResults.data.products.length > 0 && (
                          <div>
                            <p className="px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                              Products
                            </p>
                            {searchResults.data.products.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate(`/inventory/products/${p.id}`);
                                }}
                                className="w-full text-left px-2 py-1.5 rounded hover:bg-surface-subtle flex justify-between"
                              >
                                <span className="font-medium text-ink truncate">
                                  {p.name} ({p.sku})
                                </span>
                                <span className="text-ink-secondary">
                                  {formatSellingPrice(p.selling_price, activeOrg?.currency || 'INR')}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.data.invoices.length > 0 && (
                          <div>
                            <p className="px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                              Invoices
                            </p>
                            {searchResults.data.invoices.map((i) => (
                              <button
                                key={i.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate(`/sales/invoices/${i.id}`);
                                }}
                                className="w-full text-left px-2 py-1.5 rounded hover:bg-surface-subtle flex justify-between"
                              >
                                <span className="font-medium text-ink truncate">
                                  {i.invoice_number} | {i.customer_name_snapshot}
                                </span>
                                <span className="text-ink-secondary">
                                  {formatCurrency(i.grand_total)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.data.customers.length > 0 && (
                          <div>
                            <p className="px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                              Customers
                            </p>
                            {searchResults.data.customers.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate(`/contacts/customers/${c.id}`);
                                }}
                                className="w-full text-left px-2 py-1.5 rounded hover:bg-surface-subtle flex justify-between"
                              >
                                <span className="font-medium text-ink">{c.name}</span>
                                <span className="text-ink-secondary">{c.phone}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {searchResults.data.suppliers.length > 0 && (
                          <div>
                            <p className="px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                              Suppliers
                            </p>
                            {searchResults.data.suppliers.map((s) => (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate(`/contacts/suppliers/${s.id}`);
                                }}
                                className="w-full text-left px-2 py-1.5 rounded hover:bg-surface-subtle flex justify-between"
                              >
                                <span className="font-medium text-ink">{s.name}</span>
                                <span className="text-ink-secondary">{s.phone}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Theme Toggle (Light / Dark only) */}
            <button
              type="button"
              onClick={toggleTheme}
              title={`Switch to ${themeLabel} mode`}
              aria-label={`Switch to ${themeLabel} mode`}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-line text-xs font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink whitespace-nowrap shrink-0"
            >
              <ThemeIcon className="h-4 w-4" strokeWidth={1.75} />
              <span className="hidden xl:inline">{themeLabel}</span>
            </button>

            {/* Notifications Bell */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Notifications"
                className="relative h-9 w-9 inline-flex items-center justify-center rounded-md border border-line text-ink-secondary hover:bg-surface-subtle hover:text-ink shrink-0"
              >
                <Bell className="h-4 w-4" strokeWidth={1.75} />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#DC2626] text-[#FFFFFF] text-[10px] font-semibold flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-1.5 w-80 bg-surface border border-line rounded-lg shadow-modal z-50 overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-line flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink">Notifications</span>
                    <Link
                      to="/notifications"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-brand hover:underline font-medium"
                    >
                      View all
                    </Link>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-line">
                    {(notificationsQuery.data?.items ?? []).length === 0 ? (
                      <p className="p-4 text-xs text-ink-secondary text-center">No alerts right now</p>
                    ) : (
                      notificationsQuery.data?.items.slice(0, 6).map((n) => (
                        <div
                          key={n.id}
                          className={`p-3 text-xs ${n.isRead ? 'opacity-70' : 'bg-brand-light/30'}`}
                        >
                          <p className="font-medium text-ink">{n.title}</p>
                          <p className="text-ink-secondary mt-0.5 line-clamp-2">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {hasPermission('sales:create') && (
              <Link
                to="/sales/new"
                className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-md bg-brand text-brand-on text-xs sm:text-sm font-medium hover:bg-brand-hover whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="h-4 w-4" strokeWidth={1.75} />
                New Invoice
              </Link>
            )}

            <div className="text-right hidden sm:block">
              <p className="text-xs font-medium text-ink leading-tight">
                {data?.user.fullName}
              </p>
              <p className="text-[11px] text-ink-secondary leading-tight capitalize">
                {data?.roles[0]?.replace(/_/g, ' ') || 'Staff'}
              </p>
            </div>
          </div>
        </header>

        {!isOnline && (
          <div className="bg-status-warningBg border-b border-status-warningBorder px-4 py-2 text-xs text-status-warningText flex items-center justify-between no-print">
            <span className="flex items-center gap-2">
              <WifiOff className="h-3.5 w-3.5" />
              You are currently offline. Some operations may fail until reconnected.
            </span>
            <Link to="/offline" className="underline font-medium">
              Offline details
            </Link>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
