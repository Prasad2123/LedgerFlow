import { zodResolver } from '@hookform/resolvers/zod';
import { Briefcase, Building2, CheckCircle2, Handshake } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { Select } from '../../components/ui/Select';
import { Textarea } from '../../components/ui/Textarea';
import { apiClient, ApiClientError } from '../../services/apiClient';
import { usePageSeo } from '../../utils/seo';

const partnerSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(200),
  companyName: z.string().trim().min(2, 'Enter your business or firm name').max(200),
  email: z.string().trim().email('Enter a valid business email'),
  phone: z.string().trim().max(30).optional(),
  city: z.string().trim().max(120).optional(),
  partnerType: z.enum(['reseller', 'accountant_partner', 'implementation', 'technology']),
  message: z
    .string()
    .trim()
    .min(10, 'Please share at least 10 characters about your business or partnership interest')
    .max(2000),
});

type PartnerFormValues = z.infer<typeof partnerSchema>;

export function PartnersPage() {
  usePageSeo({
    title: 'Partner With Us — LedgerFlow',
    description:
      'Join LedgerFlow as a regional software reseller, accounting practice, or implementation partner.',
    canonicalPath: '/partners',
  });

  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PartnerFormValues>({
    resolver: zodResolver(partnerSchema),
    defaultValues: {
      partnerType: 'reseller',
    },
  });

  const onSubmit = async (values: PartnerFormValues) => {
    setServerError(null);
    setSubmittedId(null);
    try {
      const res = await apiClient.post<{ id: string }>('/public/partner-inquiries', values);
      setSubmittedId(res.id);
      reset({ partnerType: 'reseller' });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError('Unable to submit partnership enquiry right now. Please try again shortly.');
      }
    }
  };

  return (
    <div className="bg-surface-bg">
      <section className="bg-surface border-b border-line py-14">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <h1 className="text-3xl sm:text-4xl font-semibold text-ink tracking-tight">
            Partner With LedgerFlow
          </h1>
          <p className="mt-3 text-base text-ink-secondary max-w-2xl leading-relaxed">
            Work with LedgerFlow as a regional reseller, chartered accountant practice, or ERP
            implementation specialist to help retail and wholesale businesses modernize billing and inventory.
          </p>
        </div>
      </section>

      <section className="py-12 pb-16">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-surface border border-line rounded-xl p-5 shadow-card space-y-2">
              <Handshake className="h-5 w-5 text-brand" strokeWidth={1.75} />
              <h2 className="text-base font-semibold text-ink">Channel &amp; Reseller Partners</h2>
              <p className="text-sm text-ink-secondary">
                Deliver turnkey inventory and GST billing deployments for local retail stores and distributors.
              </p>
            </div>
            <div className="bg-surface border border-line rounded-xl p-5 shadow-card space-y-2">
              <Briefcase className="h-5 w-5 text-brand" strokeWidth={1.75} />
              <h2 className="text-base font-semibold text-ink">Accounting &amp; Tax Practices</h2>
              <p className="text-sm text-ink-secondary">
                Standardize client invoice records, GST tax summaries, and purchase ledgers cleanly across client organizations.
              </p>
            </div>
            <div className="bg-surface border border-line rounded-xl p-5 shadow-card space-y-2">
              <Building2 className="h-5 w-5 text-brand" strokeWidth={1.75} />
              <h2 className="text-base font-semibold text-ink">Implementation Consultants</h2>
              <p className="text-sm text-ink-secondary">
                Assist growing multi-warehouse teams with catalog CSV migration, staff role templates, and operational training.
              </p>
            </div>
          </div>

          <div className="lg:col-span-7">
            <Card className="p-6 sm:p-7">
              <h2 className="text-lg font-semibold text-ink">Partnership &amp; Pricing Enquiry</h2>
              <p className="text-sm text-ink-secondary mt-1 mb-5">
                Submit your organization details below and our team will respond.
              </p>

              {submittedId && (
                <div
                  role="status"
                  className="mb-5 p-4 rounded-lg bg-status-successBg border border-status-successBorder text-sm text-status-successText flex items-start gap-2.5"
                >
                  <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Enquiry received</p>
                    <p className="text-xs mt-0.5">
                      Your partnership enquiry was recorded (Ref: {submittedId.slice(0, 8)}).
                    </p>
                  </div>
                </div>
              )}

              {serverError && (
                <div
                  role="alert"
                  className="mb-5 p-3.5 rounded-lg bg-status-errorBg border border-status-errorBorder text-xs text-status-errorText"
                >
                  {serverError}
                </div>
              )}

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Full Name"
                    required
                    disabled={isSubmitting}
                    error={errors.fullName?.message}
                    {...register('fullName')}
                  />
                  <Input
                    label="Business / Firm Name"
                    required
                    disabled={isSubmitting}
                    error={errors.companyName?.message}
                    {...register('companyName')}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Work Email"
                    type="email"
                    required
                    disabled={isSubmitting}
                    error={errors.email?.message}
                    {...register('email')}
                  />
                  <Input
                    label="Phone Number"
                    type="tel"
                    disabled={isSubmitting}
                    error={errors.phone?.message}
                    {...register('phone')}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="City / Region"
                    disabled={isSubmitting}
                    error={errors.city?.message}
                    {...register('city')}
                  />
                  <Select
                    label="Partnership Type"
                    searchable={false}
                    disabled={isSubmitting}
                    error={errors.partnerType?.message}
                    {...register('partnerType')}
                  >
                    <option value="reseller">Channel / Software Reseller</option>
                    <option value="accountant_partner">CA / Accounting Practice</option>
                    <option value="implementation">Implementation Consultant</option>
                    <option value="technology">Technology / Integration Partner</option>
                  </Select>
                </div>

                <Textarea
                  label="How would you like to partner?"
                  required
                  rows={4}
                  disabled={isSubmitting}
                  error={errors.message?.message}
                  {...register('message')}
                />

                <div className="flex justify-end pt-1">
                  <Button type="submit" isLoading={isSubmitting}>
                    Submit Enquiry
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        </div>
      </section>
    </div>
  );
}
