import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRouter } from '../app/AppRouter';
import { Badge } from '../components/ui/Badge';
import { StatusBadge } from '../components/ui/Card';
import { DataTable } from '../components/ui/DataTable';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Select } from '../components/ui/Select';
import { ReportsPage } from '../features/reports/ReportsPage';
import { FinancialStatementsPage } from '../features/reports/FinancialStatementsPage';
import { SuperAdminPage } from '../features/admin/SuperAdminPage';
import { QuickAddProductModal } from '../components/quick-add';
import { WhatsAppShareButton } from '../components/WhatsAppShareButton';
import { matchesEntityQueryKey } from '../lib/queryKeys';
import { resolveSyncTargets, syncEntity } from '../lib/syncCache';
import { formatSellingPrice, hasSellingPrice } from '../utils/format';
import {
  buildWhatsAppDocumentMessage,
  buildWhatsAppShareUrl,
  isMobileDevice,
  normalizeWhatsAppPhone,
} from '../utils/whatsapp';
import { SalesDocPage } from '../features/sales/SalesDocPage';
import { JournalVouchersPage } from '../features/books/BooksWorkspacePages';
import { ImportWizardPage } from '../features/settings/ImportWizardPage';
import { TrashRecoveryPage } from '../features/settings/UtilitiesPages';
import { ThemeProvider, useTheme } from '../providers/ThemeProvider';
import { ToastProvider } from '../providers/ToastProvider';

// Mock apiClient so tests don't make real network requests
vi.mock('../services/apiClient', async () => {
  const actual = await vi.importActual<typeof import('../services/apiClient')>('../services/apiClient');
  return {
    ...actual,
    apiClient: {
      get: vi.fn().mockRejectedValue(new actual.ApiClientError(401, 'UNAUTHORIZED', 'Auth required')),
      post: vi.fn().mockResolvedValue({ requiresOnboarding: false }),
      put: vi.fn().mockResolvedValue({}),
      patch: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
  };
});

import { AuthProvider } from '../providers/AuthProvider';

function renderAtRoute(route: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <ToastProvider>
          <AuthProvider>
            <ThemeProvider>
              <AppRouter />
            </ThemeProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function ThemeToggleHarness() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme-state">{`${theme}:${resolvedTheme}`}</span>
      <button type="button" onClick={() => setTheme('dark')}>
        Switch Dark
      </button>
      <button type="button" onClick={() => setTheme('light')}>
        Switch Light
      </button>
    </div>
  );
}

describe('LedgerFlow Frontend Foundation & Error Pages', () => {
  it('renders dedicated 401, 403, 404, 500, 503, maintenance, and offline pages', () => {
    const routes: Array<[string, RegExp]> = [
      ['/401', /Authentication Required/i],
      ['/403', /Permission Required/i],
      ['/404', /We couldn't find that page/i],
      ['/500', /Unexpected Server Error/i],
      ['/503', /Service Temporarily Unavailable/i],
      ['/maintenance', /Platform Maintenance in Progress/i],
      ['/offline', /No Internet Connection/i],
    ];

    for (const [route, heading] of routes) {
      const { unmount } = renderAtRoute(route);
      expect(screen.getByText(heading)).toBeInTheDocument();
      unmount();
    }
  });

  it('validates login form inputs inline before submission', async () => {
    const user = userEvent.setup();
    renderAtRoute('/login');

    const submitBtn = screen.getByRole('button', { name: /Sign In/i });
    await user.click(submitBtn);

    expect(await screen.findByText(/Enter your email address or Employee ID/i)).toBeInTheDocument();
    expect(await screen.findByText(/Password is required/i)).toBeInTheDocument();
  });

  it('redirects unauthenticated users from protected /dashboard to /login', async () => {
    renderAtRoute('/dashboard');
    expect(await screen.findByText(/Sign in to your account/i)).toBeInTheDocument();
  });

  it('redirects /verify-email to /login when development mode disables email verification', async () => {
    renderAtRoute('/verify-email');
    expect(await screen.findByText(/Sign in to your account/i)).toBeInTheDocument();
  });

  it('renders DataTable empty state and rows properly', () => {
    const { rerender } = render(
      <DataTable
        columns={[{ key: 'name', header: 'Name', render: (r: { id: string; name: string }) => r.name }]}
        data={[]}
        rowKey={(r) => r.id}
        emptyTitle="Nothing here"
      />,
    );
    expect(screen.getByText('Nothing here')).toBeInTheDocument();

    rerender(
      <DataTable
        columns={[{ key: 'name', header: 'Name', render: (r: { id: string; name: string }) => r.name }]}
        data={[{ id: '1', name: 'Basmati Rice' }]}
        rowKey={(r) => r.id}
      />,
    );
    expect(screen.getByText('Basmati Rice')).toBeInTheDocument();
  });

  it('toggles Light and Dark themes on documentElement and persists to localStorage', async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    localStorage.removeItem('ledgerflow_theme');
    document.documentElement.classList.remove('dark');

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <AuthProvider>
              <ThemeProvider>
                <ThemeToggleHarness />
              </ThemeProvider>
            </AuthProvider>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole('button', { name: /Switch Dark/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('ledgerflow_theme')).toBe('dark');
    expect(screen.getByTestId('theme-state')).toHaveTextContent('dark:dark');

    await user.click(screen.getByRole('button', { name: /Switch Light/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('ledgerflow_theme')).toBe('light');
  });

  it('renders Phase 2 Badges, Reports tabs, and Import Wizard CSV templates', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <AuthProvider>
              <Badge variant="danger">Expired</Badge>
              <StatusBadge status="in_transit" />
              <ReportsPage initialTab="tax-summary" />
              <ImportWizardPage />
            </AuthProvider>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('Expired')).toBeInTheDocument();
    expect(screen.getByText('in transit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'GST Tax Summary' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Profit & Loss' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dead & Slow Stock' })).toBeInTheDocument();
    expect(screen.getByText(/CSV Data Import Wizard/i)).toBeInTheDocument();
  });

  it('toggles password visibility cleanly on Input type="password"', async () => {
    const user = userEvent.setup();
    render(<Input label="Password" type="password" defaultValue="Secret123!" />);

    const input = screen.getByLabelText('Password') as HTMLInputElement;
    expect(input.type).toBe('password');

    await user.click(screen.getByRole('button', { name: /Show password/i }));
    expect(input.type).toBe('text');

    await user.click(screen.getByRole('button', { name: /Hide password/i }));
    expect(input.type).toBe('password');
  });

  it('renders custom Select combobox, opens listbox, and updates value via mouse & keyboard', async () => {
    const user = userEvent.setup();
    const handleChange = vi.fn();
    render(
      <Select label="Role" defaultValue="cashier" onChange={handleChange}>
        <option value="cashier">Cashier</option>
        <option value="stock_manager">Stock Manager</option>
        <option value="accountant">Accountant</option>
      </Select>,
    );

    const trigger = screen.getByRole('combobox', { name: 'Role' });
    expect(trigger).toHaveTextContent('Cashier');

    await user.click(trigger);
    const listbox = screen.getByRole('listbox');
    expect(listbox).toBeInTheDocument();

    await user.click(screen.getByRole('option', { name: 'Stock Manager' }));
    expect(trigger).toHaveTextContent('Stock Manager');
    expect(handleChange).toHaveBeenCalled();
  });

  it('renders public landing website at / with hero, interactive mega menu, document showcase, and official logo', async () => {
    window.scrollTo = vi.fn();
    const user = userEvent.setup();
    renderAtRoute('/');

    expect(
      await screen.findByRole('heading', { level: 1, name: /Everything Your Business Needs\./i }),
    ).toBeInTheDocument();
    expect(screen.getAllByAltText('LedgerFlow logo').length).toBeGreaterThan(0);

    const nav = screen.getByRole('navigation', { name: /Primary Navigation/i });
    expect(nav).toHaveTextContent('Features');
    expect(nav).toHaveTextContent('Industries');
    expect(nav).toHaveTextContent('Why LedgerFlow');
    expect(nav).toHaveTextContent('Pricing');
    expect(nav).toHaveTextContent('Partner With Us');
    expect(screen.getAllByRole('link', { name: /Start Free Trial/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: /Log In/i }).length).toBeGreaterThan(0);

    // Features Mega Menu interaction
    await user.click(screen.getByRole('button', { name: /Toggle Features menu/i }));
    expect(screen.getByRole('region', { name: /Features Mega Menu/i })).toBeInTheDocument();
    expect(screen.getByText('INVENTORY MANAGEMENT')).toBeInTheDocument();
    expect(screen.getByText('SALES & BILLING')).toBeInTheDocument();

    // Industries 2-Column Mega Menu interaction
    await user.click(screen.getByRole('button', { name: /Toggle Industries menu/i }));
    const indMenu = screen.getByRole('region', { name: /Industries Mega Menu/i });
    expect(indMenu).toBeInTheDocument();
    expect(within(indMenu).getByText('COMMERCE & DISTRIBUTION')).toBeInTheDocument();
    expect(within(indMenu).getByText('SPECIALIZED VERTICALS')).toBeInTheDocument();
    expect(within(indMenu).getByText('Hardware & Sanitary')).toBeInTheDocument();

    // Document Showcase interactive switching
    expect(screen.getByRole('heading', { name: /GST Tax Invoice/i })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Purchase Order' }));
    expect((await screen.findAllByRole('heading', { name: /^Purchase Order$/i })).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('PO-2026-0041')).toBeInTheDocument();
  });

  it('renders Modal via document.body Portal at z-[100] and manages body scroll lock cleanly', () => {
    const { container, rerender } = render(
      <Modal open={true} onClose={vi.fn()} title="Employee Profile">
        <p>Ravi Kumar details</p>
      </Modal>,
    );

    // Must render inside document.body via Portal, NOT inside the inline component container
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    const dialog = screen.getByRole('dialog', { name: 'Employee Profile' });
    expect(dialog).toBeInTheDocument();
    expect(dialog.parentElement?.className).toContain('z-[100]');
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    expect(document.body.style.overflow).toBe('hidden');

    rerender(
      <Modal open={false} onClose={vi.fn()} title="Employee Profile">
        <p>Ravi Kumar details</p>
      </Modal>,
    );
    expect(document.body.style.overflow).toBe('');
  });

  it('renders Partner With Us page and validates inquiry form fields', async () => {
    window.scrollTo = vi.fn();
    const user = userEvent.setup();
    renderAtRoute('/partners');

    expect(await screen.findByRole('heading', { name: /Partner With LedgerFlow/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Submit Enquiry/i }));
    expect(await screen.findByText(/Enter your full name/i)).toBeInTheDocument();
  });

  it('renders Counter POS, Journal Vouchers, Financial Statements, and Trash & Recovery pages cleanly', () => {
    const wrap = (node: React.ReactNode) => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <ToastProvider>
              <AuthProvider>
                <ThemeProvider>{node}</ThemeProvider>
              </AuthProvider>
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    };

    const pos = wrap(<SalesDocPage mode="pos_bill" />);
    expect(pos.getByRole('heading', { name: /Counter POS/i })).toBeInTheDocument();
    pos.unmount();

    const jv = wrap(<JournalVouchersPage />);
    expect(jv.getByRole('heading', { name: /Journal Vouchers/i })).toBeInTheDocument();
    jv.unmount();

    const fs = wrap(<FinancialStatementsPage />);
    expect(fs.getByRole('heading', { name: /Financial Statements/i })).toBeInTheDocument();
    fs.unmount();

    const tr = wrap(<TrashRecoveryPage />);
    expect(tr.getByRole('heading', { name: /Trash & Recovery/i })).toBeInTheDocument();
    tr.unmount();
  });

  it('renders full Features & Industries parity in mobile/tablet navigation drawer', async () => {
    window.scrollTo = vi.fn();
    const user = userEvent.setup();
    renderAtRoute('/');

    const openBtn = await screen.findByRole('button', { name: /Open navigation menu/i });
    await user.click(openBtn);

    const drawer = screen.getByRole('region', { name: /Mobile Navigation Drawer/i });
    expect(drawer).toBeInTheDocument();
    expect(drawer.className).toContain('overflow-y-auto');

    // Expand Features accordion in mobile/tablet drawer and confirm every sidebar module appears
    await user.click(within(drawer).getByRole('button', { name: /^Features$/i }));
    expect(within(drawer).getByText('Counter POS')).toBeInTheDocument();
    expect(within(drawer).getByText('GST Compliance')).toBeInTheDocument();
    expect(within(drawer).getByText('Trash & Recovery')).toBeInTheDocument();
    expect(within(drawer).getByText(/Explore complete feature directory/i)).toBeInTheDocument();

    // Expand Industries accordion and confirm all vertical items render
    await user.click(within(drawer).getByRole('button', { name: /^Industries$/i }));
    expect(within(drawer).getByText('Garments & Textiles')).toBeInTheDocument();
    expect(within(drawer).getByText('Electronics & Mobile Retailers')).toBeInTheDocument();
  });

  it('renders Business Visual Insights & Smart Decisions and Super Admin Profit-Share Leaderboard', () => {
    const wrap = (node: React.ReactNode) => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      return render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <ToastProvider>
              <AuthProvider>
                <ThemeProvider>{node}</ThemeProvider>
              </AuthProvider>
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    };

    const rep = wrap(<ReportsPage initialTab="visual" />);
    expect(rep.getByText('Smart Business Decisions')).toBeInTheDocument();
    expect(rep.getByText('Revenue vs. Expenses vs. Net Profit')).toBeInTheDocument();
    rep.unmount();

    const adm = wrap(<SuperAdminPage section="profit-share" />);
    expect(adm.getByRole('heading', { name: /Profit & Revenue Analytics/i })).toBeInTheDocument();
    expect(adm.getByText('Business Profit-Share Leaderboard')).toBeInTheDocument();
    adm.unmount();
  });

  it('supports Select inline + Add New action with search pre-fill and optional selling price formatting', async () => {
    const user = userEvent.setup();
    const onAddNew = vi.fn();

    expect(hasSellingPrice(null)).toBe(false);
    expect(hasSellingPrice('')).toBe(false);
    expect(hasSellingPrice('0')).toBe(true);
    expect(formatSellingPrice(null)).toBe('Set at billing');

    render(
      <Select
        label="Customer"
        value=""
        onChange={() => undefined}
        addNewLabel="Add New Customer"
        onAddNew={onAddNew}
      >
        <option value="">Walk-in Customer</option>
        <option value="c1">Existing Traders</option>
      </Select>,
    );

    const trigger = screen.getByRole('combobox');
    await user.click(trigger);

    const searchBox = screen.getByPlaceholderText('Filter options...');
    await user.type(searchBox, 'Mahavir Traders');

    const dynamicAddBtn = screen.getByRole('button', {
      name: /Add "Mahavir Traders" as new customer/i,
    });
    expect(dynamicAddBtn).toBeInTheDocument();

    fireEvent.mouseDown(dynamicAddBtn);
    expect(onAddNew).toHaveBeenCalledWith('Mahavir Traders');
  });

  it('renders QuickAddProductModal with optional Selling Price label and placeholder', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <AuthProvider>
              <QuickAddProductModal
                open
                onClose={() => undefined}
                initialName="Tata Salt 1kg"
              />
            </AuthProvider>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByDisplayValue('Tata Salt 1kg')).toBeInTheDocument();
    expect(screen.getByText(/Selling Price \(Optional\)/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Leave blank to set during billing')).toBeInTheDocument();
  });

  it('normalizes Indian WhatsApp numbers, builds device-aware share URLs, and handles missing phone fallback', async () => {
    const user = userEvent.setup();

    expect(normalizeWhatsAppPhone('+91 98765-43210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone('09876543210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone('9876543210')).toBe('919876543210');

    expect(isMobileDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe(true);
    expect(isMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(false);

    const msgWithDue = buildWhatsAppDocumentMessage({
      customerName: 'Apex Traders',
      documentLabel: 'Invoice',
      documentNumber: 'INV-2026-001',
      businessName: 'Hardware Shop',
      totalAmount: 1500,
      balanceDue: 500,
      shareUrl: 'https://ledgerflow2026.netlify.app/share/abc123',
    });
    expect(msgWithDue).toContain('Hello Apex Traders,');
    expect(msgWithDue).toContain('Here is your Invoice (INV-2026-001) from *Hardware Shop*.');
    expect(msgWithDue).toContain('Balance Due:');
    expect(msgWithDue).toContain('https://ledgerflow2026.netlify.app/share/abc123');

    const msgPaid = buildWhatsAppDocumentMessage({
      customerName: 'Apex Traders',
      documentLabel: 'Quotation',
      documentNumber: 'QT-001',
      businessName: 'Hardware Shop',
      totalAmount: 1500,
      balanceDue: 0,
      shareUrl: 'https://ledgerflow2026.netlify.app/share/abc123',
    });
    expect(msgPaid).not.toContain('Balance Due:');

    expect(
      buildWhatsAppShareUrl(
        '9876543210',
        'Hi',
        'web',
        'Mozilla/5.0 (Linux; Android 14)',
      ),
    ).toBe('https://wa.me/919876543210?text=Hi');
    expect(
      buildWhatsAppShareUrl(
        '9876543210',
        'Hi',
        'web',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      ),
    ).toBe('https://web.whatsapp.com/send?phone=919876543210&text=Hi');
    expect(
      buildWhatsAppShareUrl(
        '9876543210',
        'Hi',
        'app',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      ),
    ).toBe('https://wa.me/919876543210?text=Hi');

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ToastProvider>
            <AuthProvider>
              <WhatsAppShareButton
                documentType="INVOICE"
                documentId="00000000-0000-0000-0000-000000000001"
                documentNumber="INV-2026-001"
                customerName="Walk-in Customer"
                customerPhone={null}
                totalAmount={1500}
              />
            </AuthProvider>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole('button', { name: /Share Invoice INV-2026-001 on WhatsApp/i }));
    expect(await screen.findByText(/Customer WhatsApp Number/i)).toBeInTheDocument();
  });

  it('resolves dependent sync targets and invalidates both standardized and selector query keys', () => {
    const invoiceTargets = resolveSyncTargets('invoices');
    expect(invoiceTargets).toContain('invoices');
    expect(invoiceTargets).toContain('products');
    expect(invoiceTargets).toContain('customers');
    expect(invoiceTargets).toContain('dashboard');
    expect(invoiceTargets).toContain('reports');

    expect(matchesEntityQueryKey(['products', 'org-1', {}], 'products')).toBe(true);
    expect(matchesEntityQueryKey(['products-billing', 'org-1'], 'products')).toBe(true);
    expect(matchesEntityQueryKey(['sales-invoices', 'org-1'], 'invoices')).toBe(true);
    expect(matchesEntityQueryKey(['dashboard-summary', 'org-1'], 'dashboard')).toBe(true);

    const qc = new QueryClient();
    const invSpy = vi.spyOn(qc, 'invalidateQueries');
    syncEntity(qc, 'products', { broadcast: false, businessId: 'org-1' });
    expect(invSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        refetchType: 'all',
      }),
    );
  });
});
