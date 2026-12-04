import { Clock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { AuthLayout } from '../../layouts/AuthLayout';

export function SessionExpiredPage() {
  const navigate = useNavigate();
  return (
    <AuthLayout title="Session Expired" subtitle="For your security, your session has timed out">
      <div className="text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-md bg-status-warningBg text-status-warningText flex items-center justify-center">
          <Clock className="h-6 w-6" strokeWidth={1.75} />
        </div>
        <p className="text-sm text-ink-secondary">
          Please sign in again to continue managing your inventory and invoices.
        </p>
        <Button className="w-full" onClick={() => navigate('/login')}>
          Sign In Again
        </Button>
      </div>
    </AuthLayout>
  );
}
