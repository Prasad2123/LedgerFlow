import { Wrench } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { ErrorPageTemplate } from './ErrorPageTemplate';

export function MaintenancePage() {
  return (
    <ErrorPageTemplate
      code="Scheduled Maintenance"
      title="Platform Maintenance in Progress"
      description="We are performing scheduled infrastructure updates to keep your business data fast and reliable. Please check back shortly."
      icon={Wrench}
      actions={<Button onClick={() => window.location.reload()}>Check Status</Button>}
    />
  );
}
