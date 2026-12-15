import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { queryKeys } from '../../lib/queryKeys';
import { syncEntity } from '../../lib/syncCache';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const onboardingSchema = z
  .object({
    ownerFullName: z.string().trim().min(2, 'Owner name is required'),
    ownerPhone: z.string().trim().optional(),
    businessName: z.string().trim().min(2, 'Business name is required'),
    businessType: z.string().min(2),
    addressLine1: z.string().trim().min(2, 'Address is required'),
    addressLine2: z.string().trim().optional(),
    city: z.string().trim().min(2, 'City is required'),
    state: z.string().trim().min(2, 'State is required'),
    pinCode: z.string().trim().min(3, 'PIN code is required'),
    country: z.string().trim().default('India'),
    gstRegistered: z.boolean().default(false),
    gstin: z.string().trim().toUpperCase().optional(),
    currency: z.string().default('INR'),
    timezone: z.string().default('Asia/Kolkata'),
    financialYearStartMonth: z.coerce.number().int().min(1).max(12).default(4),
    invoicePrefix: z.string().trim().min(1).max(20).default('INV'),
    defaultPaymentTerms: z.string().trim().default('Due on Receipt'),
  })
  .superRefine((d, ctx) => {
    if (d.gstRegistered) {
      if (!d.gstin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['gstin'],
          message: 'GSTIN is required when GST registered',
        });
      } else if (!GSTIN_REGEX.test(d.gstin)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['gstin'],
          message: 'Invalid 15-character GSTIN format',
        });
      }
    }
  });

type OnboardingForm = z.infer<typeof onboardingSchema>;

export function OnboardingPage() {
  const { data, activeOrg, refreshSession } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const {
    register,
    watch,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<OnboardingForm>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: {
      ownerFullName: data?.user.fullName || '',
      businessType: 'retail',
      country: 'India',
      gstRegistered: false,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      financialYearStartMonth: 4,
      invoicePrefix: 'INV',
      defaultPaymentTerms: 'Due on Receipt',
    },
  });

  const gstRegistered = watch('gstRegistered');
  const isExistingOwner = Boolean(
    activeOrg?.isOwner && (data?.memberships.some((m) => m.isOwner) ?? false),
  );
  const [selectedInventoryIds, setSelectedInventoryIds] = useState<string[]>([]);

  const ownerPoolQ = useQuery({
    queryKey: queryKeys.warehouses.pool(activeOrg?.organizationId),
    queryFn: () =>
      apiClient.get<{
        inventories: Array<{
          id: string;
          name: string;
          code: string;
          ownerBusinessName: string;
          isDefault: boolean;
        }>;
      }>('/warehouses/owner-pool'),
    enabled: isExistingOwner,
  });
  const ownerInventories = ownerPoolQ.data?.inventories ?? [];

  const toggleSharedInventory = (id: string) => {
    setSelectedInventoryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const onSubmit = async (values: OnboardingForm) => {
    try {
      await apiClient.post('/auth/onboarding/complete', {
        ...values,
        ...(selectedInventoryIds.length > 0 ? { sharedInventoryIds: selectedInventoryIds } : {}),
      });
      await refreshSession();
      syncEntity(qc, 'businesses', { businessId: activeOrg?.organizationId });
      showToast('success', 'Business workspace created');
      navigate('/dashboard');
    } catch (err) {
      setError('root', {
        message: err instanceof ApiClientError ? err.message : 'Unable to complete onboarding',
      });
    }
  };

  return (
    <div className="min-h-screen bg-surface-bg py-8 px-4">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-start justify-between gap-4 pb-5 mb-6 border-b border-line">
          <div>
            <p className="border-l-2 border-brand pl-3 text-xs font-mono uppercase tracking-[0.14em] text-ink-muted mb-2">
              Workspace Setup
            </p>
            <h1 className="text-2xl font-semibold text-ink tracking-tight">
              {isExistingOwner ? 'Create Additional Business' : 'Set Up Your Business'}
            </h1>
            <p className="text-sm text-ink-secondary mt-1">
              Configure your organization profile, tax preferences, and invoice defaults
            </p>
          </div>
          {isExistingOwner && (
            <Link
              to="/dashboard"
              className="text-xs font-medium text-brand hover:underline whitespace-nowrap pt-1"
            >
              Back to Workspace
            </Link>
          )}
        </div>

        <div className="bg-surface border border-line rounded-lg p-6">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
            {errors.root?.message && (
              <div className="p-3 rounded-md bg-status-errorBg border border-status-errorBorder text-xs text-status-errorText">
                {errors.root.message}
              </div>
            )}

            <div>
              <h2 className="text-sm font-semibold text-ink border-b border-line pb-2 mb-4">
                Owner Details
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Owner Full Name"
                  required
                  error={errors.ownerFullName?.message}
                  {...register('ownerFullName')}
                />
                <Input
                  label="Phone Number"
                  placeholder="+91 98765 43210"
                  error={errors.ownerPhone?.message}
                  {...register('ownerPhone')}
                />
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold text-ink border-b border-line pb-2 mb-4">
                Business Details
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Business Name"
                  required
                  placeholder="ABC General Store"
                  error={errors.businessName?.message}
                  {...register('businessName')}
                />
                <Select
                  label="Business Type"
                  required
                  error={errors.businessType?.message}
                  {...register('businessType')}
                >
                  <option value="retail">Retail Store</option>
                  <option value="wholesale">Wholesale / Distribution</option>
                  <option value="manufacturing">Manufacturing</option>
                  <option value="services">Services</option>
                  <option value="general_trade">General Trade</option>
                </Select>
                <div className="sm:col-span-2">
                  <Input
                    label="Address Line 1"
                    required
                    placeholder="Street / Building"
                    error={errors.addressLine1?.message}
                    {...register('addressLine1')}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label="Address Line 2"
                    placeholder="Landmark / Locality (Optional)"
                    error={errors.addressLine2?.message}
                    {...register('addressLine2')}
                  />
                </div>
                <Input label="City" required error={errors.city?.message} {...register('city')} />
                <Input label="State" required placeholder="Karnataka" error={errors.state?.message} {...register('state')} />
                <Input label="PIN Code" required error={errors.pinCode?.message} {...register('pinCode')} />
                <Input label="Country" required error={errors.country?.message} {...register('country')} />
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold text-ink border-b border-line pb-2 mb-4">
                Tax &amp; Initial Preferences
              </h2>
              <div className="mb-4">
                <label className="inline-flex items-center gap-2 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-line-strong text-brand focus:ring-brand"
                    {...register('gstRegistered')}
                  />
                  <span>This business is GST registered</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {gstRegistered && (
                  <Input
                    label="GSTIN"
                    required
                    placeholder="29ABCDE1234F1Z5"
                    description="Format validated; not verified against government portal"
                    error={errors.gstin?.message}
                    {...register('gstin')}
                  />
                )}
                <Select label="Currency" {...register('currency')}>
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                </Select>
                <Select label="Time Zone" {...register('timezone')}>
                  <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                  <option value="UTC">UTC</option>
                </Select>
                <Select label="Financial Year Start" {...register('financialYearStartMonth')}>
                  <option value={4}>April (Apr - Mar)</option>
                  <option value={1}>January (Jan - Dec)</option>
                </Select>
                <Input
                  label="Invoice Prefix"
                  required
                  error={errors.invoicePrefix?.message}
                  {...register('invoicePrefix')}
                />
                <Input
                  label="Default Payment Terms"
                  error={errors.defaultPaymentTerms?.message}
                  {...register('defaultPaymentTerms')}
                />
              </div>
            </div>

            {ownerInventories.length > 0 && (
              <div>
                <h2 className="text-sm font-semibold text-ink border-b border-line pb-2 mb-2">
                  Shared Inventories (Optional)
                </h2>
                <p className="text-xs text-ink-secondary mb-3">
                  Link existing warehouses so this business can sell directly from shared stock pools,
                  or leave unchecked to operate with its own default warehouse only.
                </p>
                <div className="divide-y divide-line border border-line rounded-md bg-surface-bg">
                  {ownerInventories.map((inv) => {
                    const checked = selectedInventoryIds.includes(inv.id);
                    return (
                      <label
                        key={inv.id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm cursor-pointer hover:bg-surface-hover"
                      >
                        <span className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSharedInventory(inv.id)}
                            className="h-4 w-4 rounded border-line-strong text-brand focus:ring-brand"
                          />
                          <span className="font-medium text-ink">{inv.name}</span>
                          <span className="text-xs font-mono text-ink-muted">({inv.code})</span>
                        </span>
                        <span className="text-xs text-ink-secondary">
                          Owner: {inv.ownerBusinessName}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2 border-t border-line">
              <Button type="submit" isLoading={isSubmitting}>
                Create Business Workspace
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
