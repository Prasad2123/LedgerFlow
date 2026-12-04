import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Barcode,
  Boxes,
  Building2,
  CalendarClock,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  Factory,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  Mail,
  MapPin,
  Menu,
  Moon,
  Package,
  Phone,
  Receipt,
  RotateCcw,
  Settings,
  Shield,
  Shirt,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Store,
  Sun,
  Truck,
  Users,
  Warehouse,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ElementType } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { LedgerFlowLogo } from '../components/ui/Logo';
import { useTheme } from '../providers/ThemeProvider';
import { apiClient } from '../services/apiClient';

interface PublicConfig {
  contactEmail: string | null;
  contactPhone: string | null;
  contactLocation: string | null;
  pricingMode: string;
}

interface MegaGroup {
  heading: string;
  items: Array<{ label: string; to: string; icon: ElementType }>;
}

const FEATURES_MEGA_GROUPS: MegaGroup[] = [
  {
    heading: 'INVENTORY MANAGEMENT',
    items: [
      { label: 'Product Management', to: '/features#inventory', icon: Package },
      { label: 'Stock Tracking', to: '/features#inventory', icon: Boxes },
      { label: 'Multiple Warehouses', to: '/features#warehouses', icon: Warehouse },
      { label: 'Stock Transfers', to: '/features#warehouses', icon: Truck },
      { label: 'Batch & Expiry Tracking', to: '/features#inventory', icon: CalendarClock },
      { label: 'Barcode Lookup', to: '/features#inventory', icon: Barcode },
      { label: 'Stock Adjustments', to: '/features#inventory', icon: SlidersHorizontal },
      { label: 'Stock Valuation', to: '/features#reports', icon: ClipboardCheck },
    ],
  },
  {
    heading: 'SALES & BILLING',
    items: [
      { label: 'GST Invoices', to: '/features#billing', icon: FileText },
      { label: 'Non-GST Invoices', to: '/features#billing', icon: Receipt },
      { label: 'Quotations', to: '/features#billing', icon: FileSpreadsheet },
      { label: 'Sales Orders', to: '/features#billing', icon: ClipboardList },
      { label: 'Sales Returns', to: '/features#billing', icon: RotateCcw },
      { label: 'Credit Notes', to: '/features#billing', icon: FileCheck2 },
      { label: 'Payment Receipts', to: '/features#billing', icon: CreditCard },
    ],
  },
  {
    heading: 'PURCHASE MANAGEMENT',
    items: [
      { label: 'Purchase Entries', to: '/features#purchases', icon: FileCheck2 },
      { label: 'Purchase Orders', to: '/features#purchases', icon: ClipboardList },
      { label: 'Goods Receipts (GRNs)', to: '/features#purchases', icon: ClipboardCheck },
      { label: 'Purchase Returns', to: '/features#purchases', icon: RotateCcw },
      { label: 'Debit Notes', to: '/features#purchases', icon: FileText },
      { label: 'Supplier Management', to: '/features#purchases', icon: Truck },
    ],
  },
  {
    heading: 'FINANCE & REPORTING',
    items: [
      { label: 'Expenses', to: '/features#reports', icon: Receipt },
      { label: 'Customer Ledgers', to: '/features#reports', icon: Users },
      { label: 'Supplier Ledgers', to: '/features#reports', icon: Truck },
      { label: 'Inventory Reports', to: '/features#reports', icon: Boxes },
      { label: 'Sales Reports', to: '/features#reports', icon: BarChart3 },
      { label: 'Purchase Reports', to: '/features#reports', icon: ShoppingBag },
      { label: 'GST Tax Summary', to: '/features#reports', icon: FileText },
    ],
  },
  {
    heading: 'TEAM & BUSINESS',
    items: [
      { label: 'Employee Accounts', to: '/features#team', icon: Users },
      { label: 'Role-Based Permissions', to: '/features#team', icon: Shield },
      { label: 'Business Settings', to: '/features#team', icon: Settings },
      { label: 'Audit Logs', to: '/why-ledgerflow#security', icon: ClipboardCheck },
      { label: 'Organization Control', to: '/features#team', icon: Building2 },
      { label: 'Business Dashboard', to: '/features#reports', icon: LayoutDashboard },
    ],
  },
];

interface IndustryGroup {
  heading: string;
  items: Array<{
    label: string;
    description: string;
    to: string;
    icon: ElementType;
  }>;
}

const INDUSTRIES_MEGA_GROUPS: IndustryGroup[] = [
  {
    heading: 'COMMERCE & DISTRIBUTION',
    items: [
      {
        label: 'Retail Stores',
        description: 'Fast counter POS billing, barcode scanning, and multi-terminal stock sync.',
        to: '/industries#retail',
        icon: Store,
      },
      {
        label: 'Wholesale Businesses',
        description: 'Bulk pricing tiers, credit limits, and GST tax invoicing.',
        to: '/industries#wholesale',
        icon: Boxes,
      },
      {
        label: 'Distributors',
        description: 'Multi-warehouse transfers, dispatch challans, and route tracking.',
        to: '/industries#distributors',
        icon: Truck,
      },
      {
        label: 'Manufacturing',
        description: 'Raw material control, batch/expiry tracking, and purchase GRNs.',
        to: '/industries#manufacturing',
        icon: Factory,
      },
    ],
  },
  {
    heading: 'SPECIALIZED VERTICALS',
    items: [
      {
        label: 'Hardware & Sanitary',
        description: 'Variant and unit conversions, HSN-coded bills, and party ledgers.',
        to: '/industries#hardware',
        icon: Wrench,
      },
      {
        label: 'Electronics & Mobile Retailers',
        description: 'Serial/batch tracking, warranty logs, and stock audits.',
        to: '/industries#electronics',
        icon: Smartphone,
      },
      {
        label: 'Garments & Textiles',
        description: 'Size/color variants, seasonal stock counts, and fast reorders.',
        to: '/industries#garments',
        icon: Shirt,
      },
    ],
  },
];

export function PublicLayout() {
  const { pathname, hash } = useLocation();
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileFeaturesOpen, setMobileFeaturesOpen] = useState(false);
  const [mobileIndustriesOpen, setMobileIndustriesOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<'features' | 'industries' | null>(null);
  const [pinnedMenu, setPinnedMenu] = useState<'features' | 'industries' | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const navRef = useRef<HTMLDivElement>(null);

  const publicConfigQ = useQuery({
    queryKey: ['public-config'],
    queryFn: () => apiClient.get<PublicConfig>('/public/config'),
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    setMobileOpen(false);
    setOpenMenu(null);
    setPinnedMenu(null);
    if (hash) {
      const id = hash.replace('#', '');
      const timer = window.setTimeout(() => {
        const el = document.getElementById(id);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
      return () => window.clearTimeout(timer);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
    return undefined;
  }, [pathname, hash]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setPinnedMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setPinnedMenu(null);
        setMobileOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const scheduleClose = () => {
    if (pinnedMenu) return;
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    closeTimerRef.current = window.setTimeout(() => setOpenMenu(null), 160);
  };

  const toggleMenu = (target: 'features' | 'industries') => {
    if (pinnedMenu === target) {
      setPinnedMenu(null);
      setOpenMenu(null);
    } else {
      setPinnedMenu(target);
      setOpenMenu(target);
    }
  };

  const cancelClose = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const cfg = publicConfigQ.data;

  return (
    <div className="min-h-screen flex flex-col bg-surface-bg text-ink">
      {/* Shared Public Header */}
      <header className="sticky top-0 z-40 bg-[#FBF9F5] dark:bg-[#16212B] border-b border-line">
        <div
          ref={navRef}
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 relative"
        >
          <Link to="/" className="shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-md">
            <LedgerFlowLogo size="md" showText />
          </Link>

          {/* Desktop Navigation */}
          <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-1">
            {/* Features Mega Menu Trigger */}
            <div
              onMouseEnter={() => {
                cancelClose();
                setOpenMenu('features');
              }}
              onMouseLeave={scheduleClose}
              className="flex items-center"
            >
              <NavLink
                to="/features"
                className={({ isActive }) =>
                  `pl-3 pr-1 py-2 rounded-l-md text-sm font-medium transition-colors ${
                    isActive ? 'text-brand font-semibold' : 'text-ink-secondary hover:text-ink'
                  }`
                }
              >
                Features
              </NavLink>
              <button
                type="button"
                aria-label="Toggle Features menu"
                aria-expanded={openMenu === 'features'}
                onClick={() => toggleMenu('features')}
                className="py-2 pr-2.5 pl-1 rounded-r-md text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                    openMenu === 'features' ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {/* Industries Mega Menu Trigger */}
            <div
              onMouseEnter={() => {
                cancelClose();
                setOpenMenu('industries');
              }}
              onMouseLeave={scheduleClose}
              className="flex items-center"
            >
              <NavLink
                to="/industries"
                className={({ isActive }) =>
                  `pl-3 pr-1 py-2 rounded-l-md text-sm font-medium whitespace-nowrap transition-colors ${
                    isActive ? 'text-brand font-semibold' : 'text-ink-secondary hover:text-ink'
                  }`
                }
              >
                Industries
              </NavLink>
              <button
                type="button"
                aria-label="Toggle Industries menu"
                aria-expanded={openMenu === 'industries'}
                onClick={() => toggleMenu('industries')}
                className="py-2 pr-2.5 pl-1 rounded-r-md text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${
                    openMenu === 'industries' ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            <NavLink
              to="/why-ledgerflow"
              className={({ isActive }) =>
                `px-3 py-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive ? 'text-brand font-semibold' : 'text-ink-secondary hover:text-ink'
                }`
              }
            >
              Why LedgerFlow
            </NavLink>

            <NavLink
              to="/pricing"
              className={({ isActive }) =>
                `px-3 py-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive ? 'text-brand font-semibold' : 'text-ink-secondary hover:text-ink'
                }`
              }
            >
              Pricing
            </NavLink>

            <NavLink
              to="/partners"
              className={({ isActive }) =>
                `px-3 py-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive ? 'text-brand font-semibold' : 'text-ink-secondary hover:text-ink'
                }`
              }
            >
              Partner With Us
            </NavLink>
          </nav>

          {/* Right Header Actions */}
          <div className="hidden lg:flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              aria-label={resolvedTheme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
              className="h-9 px-2.5 rounded-md border border-line bg-surface text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-subtle inline-flex items-center gap-1.5 transition-colors"
            >
              {resolvedTheme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Dark</span>
                </>
              )}
            </button>

            <Link
              to="/login"
              className="px-3.5 py-2 rounded-md text-sm font-medium text-ink hover:bg-surface-subtle whitespace-nowrap transition-colors"
            >
              Log In
            </Link>

            <Link
              to="/register"
              className="px-4 py-2 rounded-md bg-brand text-brand-on text-sm font-medium hover:bg-brand-hover whitespace-nowrap transition-colors shadow-card"
            >
              Start Free Trial
            </Link>
          </div>

          {/* Mobile Buttons */}
          <div className="flex lg:hidden items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
              aria-label={resolvedTheme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
              className="h-9 w-9 inline-flex items-center justify-center rounded-md border border-line bg-surface text-ink-secondary"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Moon className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              className="h-9 w-9 inline-flex items-center justify-center rounded-md border border-line bg-surface text-ink"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>

          {/* Full-Width Desktop Features Mega Menu Panel */}
          {openMenu === 'features' && (
            <div
              onMouseEnter={cancelClose}
              onMouseLeave={scheduleClose}
              role="region"
              aria-label="Features Mega Menu"
              className="hidden lg:block absolute left-4 right-4 top-full mt-1 bg-surface border border-line rounded-xl shadow-modal p-6 z-50"
            >
              <div className="grid grid-cols-5 gap-5">
                {FEATURES_MEGA_GROUPS.map((group) => (
                  <div key={group.heading} className="space-y-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-brand pb-1.5 border-b border-line">
                      {group.heading}
                    </p>
                    <ul className="space-y-1">
                      {group.items.map((item) => {
                        const ItemIcon = item.icon;
                        return (
                          <li key={item.label}>
                            <Link
                              to={item.to}
                              onClick={() => {
                                setOpenMenu(null);
                                setPinnedMenu(null);
                              }}
                              className="flex items-center gap-2 px-2 py-1.5 rounded-md text-xs font-medium text-ink-secondary hover:text-ink hover:bg-surface-subtle transition-colors"
                            >
                              <ItemIcon className="h-3.5 w-3.5 text-brand shrink-0" strokeWidth={1.75} />
                              <span className="truncate">{item.label}</span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
              <div className="mt-5 pt-4 border-t border-line flex items-center justify-between text-xs">
                <span className="text-ink-secondary">
                  All features operate on shared organization inventory with role-based permissions.
                </span>
                <Link
                  to="/features"
                  onClick={() => {
                    setOpenMenu(null);
                    setPinnedMenu(null);
                  }}
                  className="font-semibold text-brand hover:underline"
                >
                  Explore complete feature directory
                </Link>
              </div>
            </div>
          )}

          {/* Wide 2-Column Desktop Industries Mega Menu Panel */}
          {openMenu === 'industries' && (
            <div
              onMouseEnter={cancelClose}
              onMouseLeave={scheduleClose}
              role="region"
              aria-label="Industries Mega Menu"
              className="hidden lg:block absolute left-4 right-4 max-w-4xl mx-auto top-full mt-1 bg-surface border border-line rounded-xl shadow-modal p-6 z-50"
            >
              <div className="grid grid-cols-2 gap-6">
                {INDUSTRIES_MEGA_GROUPS.map((group) => (
                  <div key={group.heading} className="space-y-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-brand pb-2 border-b border-line">
                      {group.heading}
                    </p>
                    <div className="space-y-1.5">
                      {group.items.map((item) => {
                        const ItemIcon = item.icon;
                        return (
                          <Link
                            key={item.label}
                            to={item.to}
                            onClick={() => {
                              setOpenMenu(null);
                              setPinnedMenu(null);
                            }}
                            className="flex items-start gap-3 p-2.5 rounded-lg hover:bg-surface-subtle transition-colors group"
                          >
                            <span className="w-9 h-9 rounded-md bg-brand-light text-brand flex items-center justify-center shrink-0">
                              <ItemIcon className="h-4 w-4" strokeWidth={1.75} />
                            </span>
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold text-ink group-hover:text-brand transition-colors">
                                {item.label}
                              </span>
                              <span className="block text-xs text-ink-secondary leading-snug mt-0.5">
                                {item.description}
                              </span>
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-5 pt-4 border-t border-line flex items-center justify-between text-xs">
                <span className="text-ink-secondary">
                  Designed for inventory-based retail, wholesale, warehouse, and trading teams.
                </span>
                <Link
                  to="/industries"
                  onClick={() => {
                    setOpenMenu(null);
                    setPinnedMenu(null);
                  }}
                  className="font-semibold text-brand hover:underline"
                >
                  Explore all industries
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="lg:hidden border-t border-line bg-surface px-4 py-4 space-y-2 max-h-[82vh] overflow-y-auto">
            <div>
              <button
                type="button"
                onClick={() => setMobileFeaturesOpen((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm font-medium text-ink hover:bg-surface-subtle"
              >
                <span>Features</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${mobileFeaturesOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {mobileFeaturesOpen && (
                <div className="pl-4 py-1.5 space-y-3 border-l border-line ml-3">
                  {FEATURES_MEGA_GROUPS.map((group) => (
                    <div key={group.heading} className="space-y-1">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        {group.heading}
                      </p>
                      {group.items.slice(0, 4).map((it) => (
                        <Link
                          key={it.label}
                          to={it.to}
                          className="block py-1 text-xs text-ink-secondary hover:text-ink"
                        >
                          {it.label}
                        </Link>
                      ))}
                    </div>
                  ))}
                  <Link to="/features" className="block text-xs font-semibold text-brand">
                    View all features
                  </Link>
                </div>
              )}
            </div>
            <div>
              <button
                type="button"
                onClick={() => setMobileIndustriesOpen((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm font-medium text-ink hover:bg-surface-subtle"
              >
                <span>Industries</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${mobileIndustriesOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {mobileIndustriesOpen && (
                <div className="pl-4 py-1.5 space-y-2 border-l border-line ml-3">
                  {INDUSTRIES_MEGA_GROUPS.flatMap((g) => g.items).map((ind) => (
                    <Link
                      key={ind.label}
                      to={ind.to}
                      className="block py-1 text-xs text-ink-secondary hover:text-ink"
                    >
                      {ind.label}
                    </Link>
                  ))}
                  <Link to="/industries" className="block text-xs font-semibold text-brand">
                    View all industries
                  </Link>
                </div>
              )}
            </div>
            <Link
              to="/why-ledgerflow"
              className="block px-3 py-2 rounded-md text-sm font-medium text-ink hover:bg-surface-subtle"
            >
              Why LedgerFlow
            </Link>
            <Link
              to="/pricing"
              className="block px-3 py-2 rounded-md text-sm font-medium text-ink hover:bg-surface-subtle"
            >
              Pricing
            </Link>
            <Link
              to="/partners"
              className="block px-3 py-2 rounded-md text-sm font-medium text-ink hover:bg-surface-subtle"
            >
              Partner With Us
            </Link>
            <div className="pt-3 border-t border-line flex flex-col gap-2">
              <Link
                to="/login"
                className="w-full py-2.5 text-center rounded-md border border-line-strong text-sm font-medium text-ink"
              >
                Log In
              </Link>
              <Link
                to="/register"
                className="w-full py-2.5 text-center rounded-md bg-brand text-brand-on text-sm font-medium"
              >
                Start Free Trial
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* Main Public Content */}
      <main className="flex-1">
        <Outlet />
      </main>

      {/* Shared Deep Navy Footer */}
      <footer className="bg-[#0F2437] text-[#EDF2F6] border-t border-[#223A52]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8">
            <div className="lg:col-span-2 space-y-4">
              <LedgerFlowLogo size="md" showText invertText subtitle="Inventory & Billing SaaS" />
              <p className="text-sm text-[#A8B5C0] max-w-sm leading-relaxed">
                LedgerFlow brings inventory tracking, GST billing, purchases, multi-warehouse operations,
                and role-based employee permissions into one structured workspace.
              </p>
              {(cfg?.contactEmail || cfg?.contactPhone || cfg?.contactLocation) && (
                <div className="space-y-1.5 text-xs text-[#A8B5C0] pt-1">
                  {cfg.contactEmail && (
                    <p className="flex items-center gap-2">
                      <Mail className="h-3.5 w-3.5 text-[#8FB5CF]" />
                      <span>{cfg.contactEmail}</span>
                    </p>
                  )}
                  {cfg.contactPhone && (
                    <p className="flex items-center gap-2">
                      <Phone className="h-3.5 w-3.5 text-[#8FB5CF]" />
                      <span>{cfg.contactPhone}</span>
                    </p>
                  )}
                  {cfg.contactLocation && (
                    <p className="flex items-center gap-2">
                      <MapPin className="h-3.5 w-3.5 text-[#8FB5CF]" />
                      <span>{cfg.contactLocation}</span>
                    </p>
                  )}
                </div>
              )}
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#FFFFFF] mb-3">
                Product
              </h3>
              <ul className="space-y-2 text-sm text-[#A8B5C0]">
                <li>
                  <Link to="/features#inventory" className="hover:text-[#FFFFFF] transition-colors">
                    Inventory Management
                  </Link>
                </li>
                <li>
                  <Link to="/features#billing" className="hover:text-[#FFFFFF] transition-colors">
                    Sales &amp; GST Invoicing
                  </Link>
                </li>
                <li>
                  <Link to="/features#purchases" className="hover:text-[#FFFFFF] transition-colors">
                    Purchases &amp; GRNs
                  </Link>
                </li>
                <li>
                  <Link to="/features#warehouses" className="hover:text-[#FFFFFF] transition-colors">
                    Warehouse Transfers
                  </Link>
                </li>
                <li>
                  <Link to="/features#reports" className="hover:text-[#FFFFFF] transition-colors">
                    Business Reports
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#FFFFFF] mb-3">
                Industries
              </h3>
              <ul className="space-y-2 text-sm text-[#A8B5C0]">
                <li>
                  <Link to="/industries#retail" className="hover:text-[#FFFFFF] transition-colors">
                    Retail Stores
                  </Link>
                </li>
                <li>
                  <Link to="/industries#wholesale" className="hover:text-[#FFFFFF] transition-colors">
                    Wholesale &amp; Distribution
                  </Link>
                </li>
                <li>
                  <Link to="/industries#manufacturing" className="hover:text-[#FFFFFF] transition-colors">
                    Manufacturing
                  </Link>
                </li>
                <li>
                  <Link to="/industries#hardware" className="hover:text-[#FFFFFF] transition-colors">
                    Hardware &amp; Electronics
                  </Link>
                </li>
                <li>
                  <Link to="/industries#garments" className="hover:text-[#FFFFFF] transition-colors">
                    Garments &amp; Textiles
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#FFFFFF] mb-3">
                Company &amp; Legal
              </h3>
              <ul className="space-y-2 text-sm text-[#A8B5C0]">
                <li>
                  <Link to="/why-ledgerflow" className="hover:text-[#FFFFFF] transition-colors">
                    Why LedgerFlow
                  </Link>
                </li>
                <li>
                  <Link to="/pricing" className="hover:text-[#FFFFFF] transition-colors">
                    Pricing
                  </Link>
                </li>
                <li>
                  <Link to="/partners" className="hover:text-[#FFFFFF] transition-colors">
                    Partner With Us
                  </Link>
                </li>
                <li>
                  <Link to="/privacy" className="hover:text-[#FFFFFF] transition-colors">
                    Privacy Policy
                  </Link>
                </li>
                <li>
                  <Link to="/terms" className="hover:text-[#FFFFFF] transition-colors">
                    Terms of Service
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 pt-6 border-t border-[#223A52] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#A8B5C0]">
            <p>&copy; {new Date().getFullYear()} LedgerFlow. All rights reserved.</p>
            <div className="flex items-center gap-4">
              <Link to="/login" className="hover:text-[#FFFFFF] transition-colors">
                Log In
              </Link>
              <Link to="/register" className="hover:text-[#FFFFFF] transition-colors">
                Start Free Trial
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
