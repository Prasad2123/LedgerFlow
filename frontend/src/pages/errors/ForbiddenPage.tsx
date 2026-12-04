import { ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { ErrorPageTemplate } from './ErrorPageTemplate';

export function ForbiddenPage() {
  const navigate = useNavigate();
  return (
    <ErrorPageTemplate
      code="403 — Access Denied"
      title="Permission Required"
      description="Your current role does not have permission to access this section. Contact your business administrator if you need access."
      icon={ShieldAlert}
      actions={
        <>
          <Button variant="secondary" onClick={() => navigate(-1)}>
            Go Back
          </Button>
          <Button onClick={() => navigate('/dashboard')}>Return to Dashboard</Button>
        </>
      }
    />
  );
}
