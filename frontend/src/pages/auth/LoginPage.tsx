import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { AuthLayout } from '../../layouts/AuthLayout';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email address or Employee ID')
    .refine(
      (val) =>
        val.includes('@')
          ? z.string().email().safeParse(val).success
          : /^[A-Za-z0-9_-]{2,40}$/.test(val),
      'Enter a valid email address or Employee ID (e.g. EMP-0002)',
    ),
  organizationName: z.string().trim().optional(),
  password: z.string().min(1, 'Password is required'),
});

type LoginForm = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { refreshSession } = useAuth();
  const { showToast } = useToast();
  const fromPath = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;

  const {
    register,
    handleSubmit,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  const identifierValue = watch('email') ?? '';
  const isEmployeeIdMode = identifierValue.trim().length > 0 && !identifierValue.includes('@');

  const onSubmit = async (values: LoginForm) => {
    try {
      const res = await apiClient.post<{
        role?: 'USER' | 'SUPER_ADMIN';
        user?: { role?: 'USER' | 'SUPER_ADMIN' };
        requiresOnboarding: boolean;
        mustChangePassword?: boolean;
      }>('/auth/login', {
        email: values.email.trim(),
        organizationName: values.organizationName?.trim() || undefined,
        password: values.password,
      });
      await refreshSession();
      showToast('success', 'Signed in successfully');
      const role = res.role || res.user?.role;
      if (role === 'SUPER_ADMIN') {
        navigate('/admin', { replace: true });
        return;
      }
      if (res.mustChangePassword) {
        navigate('/change-password', { replace: true });
        return;
      }
      const target =
        fromPath && !['/login', '/register', '/verify-email', '/change-password', '/admin'].includes(fromPath) && !fromPath.startsWith('/admin/')
          ? fromPath
          : '/dashboard';
      navigate(res.requiresOnboarding ? '/onboarding' : target, { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.isNetworkError) {
          setError('root', {
            message: 'Unable to reach LedgerFlow servers. Check your internet connection and try again.',
          });
        } else if (err.status === 503) {
          setError('root', {
            message: err.message || 'Authentication service is temporarily unavailable. Please retry in a moment.',
          });
        } else {
          setError('root', { message: err.message });
        }
      } else {
        setError('root', { message: 'Unable to sign in right now. Please try again.' });
      }
    }
  };

  return (
    <AuthLayout title="Sign in to your account" subtitle="Enter your credentials to access your workspace">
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
          label="Email Address or Employee ID"
          type="text"
          required
          autoComplete="username"
          disabled={isSubmitting}
          error={errors.email?.message}
          {...register('email')}
        />

        {isEmployeeIdMode && (
          <Input
            label="Business Name (Optional for Employee ID)"
            type="text"
            autoComplete="organization"
            disabled={isSubmitting}
            description="Only needed if multiple organizations use the same Employee ID"
            error={errors.organizationName?.message}
            {...register('organizationName')}
          />
        )}

        <Input
          label="Password"
          type="password"
          required
          autoComplete="current-password"
          disabled={isSubmitting}
          error={errors.password?.message}
          {...register('password')}
        />

        <div className="flex items-center justify-end">
          <Link to="/forgot-password" className="text-xs font-medium text-brand hover:underline">
            Forgot password?
          </Link>
        </div>

        <Button type="submit" className="w-full" isLoading={isSubmitting}>
          Sign In
        </Button>

        <p className="text-center text-xs text-ink-secondary pt-2">
          New to LedgerFlow?{' '}
          <Link to="/register" className="font-medium text-brand hover:underline">
            Create an account
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
