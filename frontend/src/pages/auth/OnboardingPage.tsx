import { zodResolver } from '@hookform/resolvers/zod';
import { Building2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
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
  const { data, refreshSession } = useAuth();
  const { showToast } = useToast();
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

  const onSubmit = async (values: OnboardingForm) => {
    try {
      await apiClient.post('/auth/onboarding/complete', values);
      await refreshSession();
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
        <div className="flex items-center gap-2.5 mb-6">
          <div className="w-9 h-9 rounded-md bg-brand text-brand-on flex items-center justify-center">
            <Building2 className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-ink">Set Up Your Business</h1>
            <p className="text-xs text-ink-secondary">
              Configure your organization profile, tax preferences, and invoice defaults
            </p>
          </div>
        </div>

        <Card className="p-6">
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
                  <option value={4}>April (Apr – Mar)</option>
                  <option value={1}>January (Jan – Dec)</option>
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

            <div className="flex justify-end gap-3 pt-2 border-t border-line">
              <Button type="submit" isLoading={isSubmitting}>
                Create Business Workspace
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
