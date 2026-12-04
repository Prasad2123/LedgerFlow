import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './Button';

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-surface-bg flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-surface border border-line rounded-lg p-6 text-center shadow-card">
            <div className="mx-auto w-11 h-11 rounded-md bg-status-errorBg text-status-errorText flex items-center justify-center mb-4">
              <AlertTriangle className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <h1 className="text-lg font-semibold text-ink">Something went wrong</h1>
            <p className="text-sm text-ink-secondary mt-1.5">
              An unexpected interface error occurred. Try reloading the page.
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => (window.location.href = '/')}
              >
                Go to Dashboard
              </Button>
              <Button type="button" onClick={() => window.location.reload()}>
                Retry
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
