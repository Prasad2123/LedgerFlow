import { ServerCrash } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { ErrorPageTemplate } from './ErrorPageTemplate';

export function ServerErrorPage() {
  const navigate = useNavigate();
  return (
    <ErrorPageTemplate
      code="500 — Internal Server Error"
      title="Unexpected Server Error"
      description="Our servers encountered an unexpected issue while processing your request. Please try again in a moment."
      icon={ServerCrash}
      actions={
        <>
          <Button variant="secondary" onClick={() => navigate('/dashboard')}>
            Dashboard
          </Button>
          <Button onClick={() => window.location.reload()}>Retry</Button>
        </>
      }
    />
  );
}
