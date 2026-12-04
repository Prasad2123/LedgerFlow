import { WifiOff } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { ErrorPageTemplate } from './ErrorPageTemplate';

export function OfflinePage() {
  const navigate = useNavigate();

  const handleRetry = () => {
    if (navigator.onLine) {
      navigate('/dashboard');
    } else {
      window.location.reload();
    }
  };

  return (
    <ErrorPageTemplate
      code="Offline"
      title="No Internet Connection"
      description="Your device appears to be offline. Reconnect to a network and retry to sync with your business workspace."
      icon={WifiOff}
      actions={<Button onClick={handleRetry}>Retry Connection</Button>}
    />
  );
}
