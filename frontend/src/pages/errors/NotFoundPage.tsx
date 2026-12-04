import { FileQuestion } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { ErrorPageTemplate } from './ErrorPageTemplate';

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <ErrorPageTemplate
      code="404 — Page Not Found"
      title="We couldn't find that page"
      description="The page you requested does not exist or may have been moved."
      icon={FileQuestion}
      actions={
        <Button onClick={() => navigate('/dashboard')}>Return to Dashboard</Button>
      }
    />
  );
}
