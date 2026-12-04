import { MailCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { AuthLayout } from '../../layouts/AuthLayout';
import { useAuth } from '../../providers/AuthProvider';
import { useToast } from '../../providers/ToastProvider';
import { apiClient, ApiClientError } from '../../services/apiClient';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const email = params.get('email') || '';
  const { emailVerificationRequired, isAuthenticated, isLoading } = useAuth();
  const { showToast } = useToast();
  const [sending, setSending] = useState(false);

  if (!emailVerificationRequired) {
    if (isLoading) {
      return (
        <div className="min-h-screen bg-surface-bg flex items-center justify-center">
          <div className="text-sm text-ink-secondary">Loading...</div>
        </div>
      );
    }
    return <Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />;
  }

  const handleResend = async () => {
    if (!email) return;
    setSending(true);
    try {
      await apiClient.post('/auth/resend-verification', { email });
      showToast('success', 'Verification email resent');
    } catch (err) {
      showToast('error', 'Could not resend email', err instanceof ApiClientError ? err.message : undefined);
    } finally {
      setSending(false);
    }
  };

  return (
    <AuthLayout title="Verify your email address" subtitle="Confirm your email to activate your business account">
      <div className="text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-md bg-brand-light text-brand flex items-center justify-center">
          <MailCheck className="h-6 w-6" strokeWidth={1.75} />
        </div>
        <p className="text-sm text-ink-secondary">
          {email
            ? `We sent a verification link to ${email}. Click the link in your inbox, then sign in to set up your business.`
            : 'If you clicked your verification link, your email is verified. Sign in to continue.'}
        </p>
        {email && (
          <Button variant="secondary" className="w-full" onClick={handleResend} isLoading={sending}>
            Resend Verification Email
          </Button>
        )}
        <Link to="/login" className="block text-sm font-medium text-brand hover:underline pt-1">
          Proceed to Sign In
        </Link>
      </div>
    </AuthLayout>
  );
}
