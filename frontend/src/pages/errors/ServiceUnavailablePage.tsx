import { CloudOff } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { ErrorPageTemplate } from './ErrorPageTemplate';

export function ServiceUnavailablePage() {
  return (
    <ErrorPageTemplate
      code="503 — Service Unavailable"
      title="Service Temporarily Unavailable"
      description="The application backend or database is temporarily unable to handle requests. Please retry shortly."
      icon={CloudOff}
      actions={<Button onClick={() => window.location.reload()}>Retry Connection</Button>}
    />
  );
}
