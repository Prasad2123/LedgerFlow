import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { AuthLayout } from '../../layouts/AuthLayout';
import { apiClient, ApiClientError } from '../../services/apiClient';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<{ email: string }>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: { email: string }) => {
    try {
      await apiClient.post('/auth/forgot-password', values);
      setSent(true);
    } catch (err) {
      setError('root', {
        message: err instanceof ApiClientError ? err.message : 'Unable to send reset link',
      });
    }
  };

  return (
    <AuthLayout title="Reset your password" subtitle="We will send a password reset link to your email">
      {sent ? (
        <div className="space-y-4">
          <div className="p-3.5 rounded-md bg-status-successBg border border-status-successBorder text-xs text-status-successText">
            If an account matches that email, a password reset link has been sent.
          </div>
          <Link to="/login" className="block text-center text-sm font-medium text-brand hover:underline">
            Return to Sign In
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {errors.root?.message && (
            <div className="p-3 rounded-md bg-status-errorBg border border-status-errorBorder text-xs text-status-errorText">
              {errors.root.message}
            </div>
          )}
          <Input
            label="Email Address"
            type="email"
            required
            placeholder="owner@yourbusiness.in"
            error={errors.email?.message}
            {...register('email')}
          />
          <Button type="submit" className="w-full" isLoading={isSubmitting}>
            Send Reset Link
          </Button>
          <p className="text-center text-xs text-ink-secondary">
            <Link to="/login" className="font-medium text-brand hover:underline">
              Back to Sign In
            </Link>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
