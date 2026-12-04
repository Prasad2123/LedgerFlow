import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { AuthLayout } from '../../layouts/AuthLayout';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';

const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required'),
    email: z.string().trim().email('Enter a valid email address'),
    phone: z.string().trim().optional(),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

type RegisterForm = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const navigate = useNavigate();
  const { refreshSession, emailVerificationRequired } = useAuth();
  const { showToast } = useToast();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (values: RegisterForm) => {
    try {
      const res = await apiClient.post<{
        requiresEmailVerification: boolean;
        authenticated?: boolean;
        requiresOnboarding?: boolean;
        email: string;
      }>('/auth/register', {
        fullName: values.fullName,
        email: values.email,
        phone: values.phone,
        password: values.password,
      });

      if (emailVerificationRequired && res.requiresEmailVerification) {
        showToast('info', 'Verification email sent', 'Please check your inbox to verify your email.');
        navigate(`/verify-email?email=${encodeURIComponent(res.email)}`);
        return;
      }

      await refreshSession();
      showToast('success', 'Your LedgerFlow account has been created successfully.');
      navigate(res.requiresOnboarding === false ? '/dashboard' : '/onboarding');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.details) {
          for (const [field, messages] of Object.entries(err.details)) {
            if (messages?.[0] && ['fullName', 'email', 'phone', 'password', 'confirmPassword'].includes(field)) {
              setError(field as keyof RegisterForm, { message: messages[0] });
            }
          }
        }
        if (err.isNetworkError) {
          setError('root', { message: 'Unable to reach the server. Please check your connection and try again.' });
        } else if (err.status === 409) {
          setError('email', { message: 'An account with this email already exists. Please sign in instead.' });
        } else if (err.status === 503) {
          setError('root', { message: err.message || 'Authentication or database service is temporarily unavailable.' });
        } else {
          setError('root', { message: err.message });
        }
      } else {
        setError('root', { message: 'Registration failed. Please try again.' });
      }
    }
  };

  return (
    <AuthLayout title="Create your business account" subtitle="Start managing inventory, billing, and GST invoices">
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {errors.root?.message && (
          <div
            role="alert"
            className="p-3 rounded-md bg-status-errorBg border border-status-errorBorder text-xs text-status-errorText"
          >
            {errors.root.message}
          </div>
        )}

        <Input
          label="Full Name"
          required
          autoComplete="name"
          disabled={isSubmitting}
          error={errors.fullName?.message}
          {...register('fullName')}
        />

        <Input
          label="Email Address"
          type="email"
          required
          autoComplete="email"
          disabled={isSubmitting}
          error={errors.email?.message}
          {...register('email')}
        />

        <Input
          label="Phone Number"
          type="tel"
          autoComplete="tel"
          disabled={isSubmitting}
          error={errors.phone?.message}
          {...register('phone')}
        />

        <Input
          label="Password"
          type="password"
          required
          autoComplete="new-password"
          disabled={isSubmitting}
          description="Minimum 8 characters"
          error={errors.password?.message}
          {...register('password')}
        />

        <Input
          label="Confirm Password"
          type="password"
          required
          autoComplete="new-password"
          disabled={isSubmitting}
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />

        <Button type="submit" className="w-full" isLoading={isSubmitting}>
          Create Account
        </Button>

        <p className="text-center text-xs text-ink-secondary pt-2">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-brand hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
