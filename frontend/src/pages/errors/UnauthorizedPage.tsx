import { Lock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { ErrorPageTemplate } from './ErrorPageTemplate';

export function UnauthorizedPage() {
  const navigate = useNavigate();
  return (
    <ErrorPageTemplate
      code="401 — Unauthorized"
      title="Authentication Required"
      description="Your session is missing or has expired. Please sign in to continue accessing your business workspace."
      icon={Lock}
      actions={
        <Button onClick={() => navigate('/login')}>Sign In</Button>
      }
    />
  );
}
