import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card, PageHeader } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { useAuth } from '../../providers/AuthProvider';
import { useTheme, type ThemeMode } from '../../providers/ThemeProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';

export type SettingsTab = 'profile' | 'tax' | 'invoice' | 'preferences';

interface OrgDetailResponse {
  organization: {
    id: string;
    name: string;
    businessType: string;
    email: string | null;
    phone: string | null;
    addressLine1: string | null;
    addressLine2: string | null;
    city: string | null;
    state: string | null;
    pinCode: string | null;
    country: string;
    gstRegistered: boolean;
    gstin: string | null;
    currency: string;
    timezone: string;
    financialYearStartMonth: number;
  };
  settings: {
    allowNegativeStock: boolean;
    blockExpiredSales?: boolean;
    discountApprovalThreshold?: string;
    valuationMethod?: string;
    taxInclusivePricing: boolean;
    defaultTaxRate: string;
    dateFormat: string;
    language: string;
  };
  invoiceSettings: {
    invoicePrefix: string;
    purchasePrefix: string;
    defaultPaymentTerms: string | null;
    defaultNotes: string | null;
    showBusinessGstin: boolean;
    showBusinessAddress: boolean;
    showBankDetails: boolean;
    bankDetails: string | null;
    footerText?: string | null;
    signatureLabel?: string | null;
    showSignature?: boolean;
  };
}

export function SettingsPage({ activeTab = 'profile' }: { activeTab?: SettingsTab }) {
  const { activeOrg, refreshSession } = useAuth();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const orgQ = useQuery({
    queryKey: ['org-current', activeOrg?.organizationId],
    queryFn: () => apiClient.get<OrgDetailResponse>('/organizations/current'),
  });

  const [orgForm, setOrgForm] = useState<Partial<OrgDetailResponse['organization']>>({});
  const [settingsForm, setSettingsForm] = useState<
    Partial<OrgDetailResponse['settings'] & OrgDetailResponse['invoiceSettings']>
  >({});

  useEffect(() => {
    if (orgQ.data) {
      setOrgForm(orgQ.data.organization);
      setSettingsForm({
        ...orgQ.data.settings,
        ...orgQ.data.invoiceSettings,
      });
    }
  }, [orgQ.data]);

  const saveProfileMutation = useMutation({
    mutationFn: () => apiClient.put('/organizations/current', orgForm),
    onSuccess: async () => {
      qc.invalidateQueries({ queryKey: ['org-current'] });
      await refreshSession();
      showToast('success', 'Business settings saved');
    },
    onError: (err) => {
      showToast('error', 'Save failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  const saveSettingsMutation = useMutation({
    mutationFn: () => apiClient.put('/organizations/settings', settingsForm),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['org-current'] });
      showToast('success', 'Settings updated');
    },
    onError: (err) => {
      showToast('error', 'Save failed', err instanceof ApiClientError ? err.message : undefined);
    },
  });

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader
        title="Business Settings"
        subtitle="Manage business profile, GST tax settings, invoice numbering, and preferences"
      />

      {orgQ.isLoading ? (
        <Card className="p-8 text-center text-sm text-ink-secondary">Loading settings...</Card>
      ) : (
        <Card className="p-6 space-y-5">
          {activeTab === 'profile' && (
            <>
              <h2 className="text-base font-semibold text-ink border-b border-line pb-2">
                General Business Profile
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Business Name"
                  value={orgForm.name ?? ''}
                  onChange={(e) => setOrgForm((p) => ({ ...p, name: e.target.value }))}
                />
                <Select
                  label="Business Type"
                  value={orgForm.businessType ?? 'retail'}
                  onChange={(e) => setOrgForm((p) => ({ ...p, businessType: e.target.value }))}
                >
                  <option value="retail">Retail</option>
                  <option value="wholesale">Wholesale</option>
                  <option value="manufacturing">Manufacturing</option>
                  <option value="services">Services</option>
                </Select>
                <Input
                  label="Business Email"
                  value={orgForm.email ?? ''}
                  onChange={(e) => setOrgForm((p) => ({ ...p, email: e.target.value }))}
                />
                <Input
                  label="Phone"
                  value={orgForm.phone ?? ''}
                  onChange={(e) => setOrgForm((p) => ({ ...p, phone: e.target.value }))}
                />
                <div className="sm:col-span-2">
                  <Input
                    label="Address Line 1"
                    value={orgForm.addressLine1 ?? ''}
                    onChange={(e) => setOrgForm((p) => ({ ...p, addressLine1: e.target.value }))}
                  />
                </div>
                <Input
                  label="City"
                  value={orgForm.city ?? ''}
                  onChange={(e) => setOrgForm((p) => ({ ...p, city: e.target.value }))}
                />
                <Input
                  label="State"
                  value={orgForm.state ?? ''}
                  onChange={(e) => setOrgForm((p) => ({ ...p, state: e.target.value }))}
                />
                <Input
                  label="PIN Code"
                  value={orgForm.pinCode ?? ''}
                  onChange={(e) => setOrgForm((p) => ({ ...p, pinCode: e.target.value }))}
                />
                <Select
                  label="Currency"
                  value={orgForm.currency ?? 'INR'}
                  onChange={(e) => setOrgForm((p) => ({ ...p, currency: e.target.value }))}
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                </Select>
              </div>
              <div className="flex justify-end">
                <Button onClick={() => saveProfileMutation.mutate()} isLoading={saveProfileMutation.isPending}>
                  Save Business Profile
                </Button>
              </div>
            </>
          )}

          {activeTab === 'tax' && (
            <>
              <h2 className="text-base font-semibold text-ink border-b border-line pb-2">
                Tax &amp; GST Configuration
              </h2>
              <label className="inline-flex items-center gap-2 text-sm text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(orgForm.gstRegistered)}
                  onChange={(e) => setOrgForm((p) => ({ ...p, gstRegistered: e.target.checked }))}
                />
                <span>Business is GST registered</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="GSTIN"
                  value={orgForm.gstin ?? ''}
                  onChange={(e) => setOrgForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))}
                  disabled={!orgForm.gstRegistered}
                />
                <Input
                  label="Registered State"
                  value={orgForm.state ?? ''}
                  onChange={(e) => setOrgForm((p) => ({ ...p, state: e.target.value }))}
                />
                <Input
                  label="Default Tax Rate (%)"
                  type="number"
                  value={settingsForm.defaultTaxRate ?? '18'}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, defaultTaxRate: e.target.value }))}
                />
              </div>
              <label className="inline-flex items-center gap-2 text-sm text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(settingsForm.taxInclusivePricing)}
                  onChange={(e) =>
                    setSettingsForm((p) => ({ ...p, taxInclusivePricing: e.target.checked }))
                  }
                />
                <span>Default to tax-inclusive product pricing</span>
              </label>
              <div className="flex justify-end gap-2">
                <Button
                  onClick={async () => {
                    await saveProfileMutation.mutateAsync();
                    await saveSettingsMutation.mutateAsync();
                  }}
                  isLoading={saveProfileMutation.isPending || saveSettingsMutation.isPending}
                >
                  Save Tax Settings
                </Button>
              </div>
            </>
          )}

          {activeTab === 'invoice' && (
            <>
              <h2 className="text-base font-semibold text-ink border-b border-line pb-2">
                Invoice Settings
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Sales Invoice Prefix"
                  value={settingsForm.invoicePrefix ?? 'INV'}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, invoicePrefix: e.target.value }))}
                />
                <Input
                  label="Purchase Number Prefix"
                  value={settingsForm.purchasePrefix ?? 'PUR'}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, purchasePrefix: e.target.value }))}
                />
                <Input
                  label="Default Payment Terms"
                  value={settingsForm.defaultPaymentTerms ?? ''}
                  onChange={(e) =>
                    setSettingsForm((p) => ({ ...p, defaultPaymentTerms: e.target.value }))
                  }
                />
              </div>
              <Textarea
                label="Default Invoice Notes"
                value={settingsForm.defaultNotes ?? ''}
                onChange={(e) => setSettingsForm((p) => ({ ...p, defaultNotes: e.target.value }))}
              />
              <Textarea
                label="Bank Details (Shown on Invoice)"
                value={settingsForm.bankDetails ?? ''}
                onChange={(e) => setSettingsForm((p) => ({ ...p, bankDetails: e.target.value }))}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Invoice Footer Text"
                  placeholder="e.g. Subject to local jurisdiction. Thank you for your business."
                  value={settingsForm.footerText ?? ''}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, footerText: e.target.value }))}
                />
                <Input
                  label="Signature Label"
                  placeholder="e.g. Authorized Signatory"
                  value={settingsForm.signatureLabel ?? ''}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, signatureLabel: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settingsForm.showBusinessGstin)}
                    onChange={(e) =>
                      setSettingsForm((p) => ({ ...p, showBusinessGstin: e.target.checked }))
                    }
                  />
                  Show Business GSTIN on printed invoices
                </label>
                <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settingsForm.showBankDetails)}
                    onChange={(e) =>
                      setSettingsForm((p) => ({ ...p, showBankDetails: e.target.checked }))
                    }
                  />
                  Show Bank Details on printed invoices
                </label>
                <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsForm.showSignature ?? true}
                    onChange={(e) =>
                      setSettingsForm((p) => ({ ...p, showSignature: e.target.checked }))
                    }
                  />
                  Show Signature Block on printed invoices
                </label>
              </div>
              <div className="flex justify-end">
                <Button onClick={() => saveSettingsMutation.mutate()} isLoading={saveSettingsMutation.isPending}>
                  Save Invoice Settings
                </Button>
              </div>
            </>
          )}

          {activeTab === 'preferences' && (
            <>
              <h2 className="text-base font-semibold text-ink border-b border-line pb-2">
                Operational &amp; Display Preferences
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select
                  label="Appearance Theme (Saved per user)"
                  value={theme}
                  onChange={(e) => setTheme(e.target.value as ThemeMode)}
                >
                  <option value="light">Light Theme</option>
                  <option value="dark">Dark Theme</option>
                </Select>
                <Select
                  label="Inventory Valuation Method"
                  value={settingsForm.valuationMethod ?? 'weighted_average'}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, valuationMethod: e.target.value }))}
                >
                  <option value="weighted_average">Weighted Moving Average</option>
                  <option value="fifo">FIFO (First-In First-Out Batches)</option>
                </Select>
                <Select
                  label="Date Format"
                  value={settingsForm.dateFormat ?? 'DD/MM/YYYY'}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, dateFormat: e.target.value }))}
                >
                  <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                </Select>
                <Input
                  label="Discount Approval Threshold (%)"
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  description="Discounts above this % require approval (0 disables)"
                  value={settingsForm.discountApprovalThreshold ?? '0'}
                  onChange={(e) =>
                    setSettingsForm((p) => ({ ...p, discountApprovalThreshold: e.target.value }))
                  }
                />
                <Select
                  label="Language"
                  value={settingsForm.language ?? 'en'}
                  onChange={(e) => setSettingsForm((p) => ({ ...p, language: e.target.value }))}
                >
                  <option value="en">English</option>
                </Select>
              </div>
              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settingsForm.allowNegativeStock)}
                    onChange={(e) =>
                      setSettingsForm((p) => ({ ...p, allowNegativeStock: e.target.checked }))
                    }
                  />
                  Allow negative stock during billing (not recommended)
                </label>
                <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsForm.blockExpiredSales ?? true}
                    onChange={(e) =>
                      setSettingsForm((p) => ({ ...p, blockExpiredSales: e.target.checked }))
                    }
                  />
                  Block sales from expired product batches automatically
                </label>
              </div>
              <div className="pt-2 border-t border-line flex items-center justify-between gap-4">
                <div className="text-xs text-ink-secondary">
                  Need to bulk upload products, customers, suppliers, or opening stock?{' '}
                  <Link to="/settings/import" className="text-brand font-medium hover:underline">
                    Open Data Import Wizard
                  </Link>
                </div>
                <Button onClick={() => saveSettingsMutation.mutate()} isLoading={saveSettingsMutation.isPending}>
                  Save Preferences
                </Button>
              </div>
            </>
          )}
        </Card>
      )}
    </div>
  );
}
