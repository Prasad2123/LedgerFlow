import { zodResolver } from '@hookform/resolvers/zod';
import { ShieldCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { AuthLayout } from '../../layouts/AuthLayout';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';

const schema = z
  .object({
    newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

type FormValues = z.infer<typeof schema>;

export function ChangeInitialPasswordPage() {
  const { data, isAuthenticated, logout, refreshSession } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  if (isAuthenticated && !data?.user?.mustChangePassword) {
    return <Navigate to={data?.requiresOnboarding ? '/onboarding' : '/dashboard'} replace />;
  }

  const onSubmit = async (values: FormValues) => {
    try {
      await apiClient.post('/auth/change-initial-password', {
        newPassword: values.newPassword,
      });
      await refreshSession();
      showToast('success', 'Password updated', 'Your personal password is now active.');
      navigate(data?.requiresOnboarding ? '/onboarding' : '/dashboard', { replace: true });
    } catch (err) {
      setError('root', {
        message: err instanceof ApiClientError ? err.message : 'Unable to update password right now',
      });
    }
  };

  return (
    <AuthLayout
      title="Set your personal password"
      subtitle="Your administrator issued a temporary password. Choose a new password to continue."
    >
      <div className="mb-4 p-3 rounded-md bg-brand-light border border-line flex items-start gap-2.5 text-xs text-ink">
        <ShieldCheck className="h-4 w-4 text-brand shrink-0 mt-0.5" strokeWidth={1.75} />
        <div>
          Signed in as <strong className="font-medium">{data?.user.email}</strong>. Workspace
          access unlocks immediately after updating your password.
        </div>
      </div>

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
          label="New Password"
          type="password"
          required
          autoComplete="new-password"
          disabled={isSubmitting}
          placeholder="Minimum 8 characters"
          error={errors.newPassword?.message}
          {...register('newPassword')}
        />

        <Input
          label="Confirm New Password"
          type="password"
          required
          autoComplete="new-password"
          disabled={isSubmitting}
          placeholder="Re-enter your new password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />

        <Button type="submit" className="w-full" isLoading={isSubmitting}>
          Update Password &amp; Continue
        </Button>

        <div className="text-center pt-1">
          <button
            type="button"
            onClick={() => void logout().then(() => navigate('/login'))}
            className="text-xs font-medium text-ink-secondary hover:text-ink hover:underline"
          >
            Sign out instead
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}

