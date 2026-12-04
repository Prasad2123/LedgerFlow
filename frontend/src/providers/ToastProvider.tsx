import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

interface ToastContextValue {
  showToast: (type: ToastType, title: string, message?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (type: ToastType, title: string, message?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { id, type, title, message }]);
      setTimeout(() => removeToast(id), 4500);
    },
    [removeToast],
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[140] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-md border bg-surface p-3.5 shadow-modal ${
              toast.type === 'success'
                ? 'border-status-successBorder'
                : toast.type === 'error'
                  ? 'border-status-errorBorder'
                  : 'border-line'
            }`}
          >
            {toast.type === 'success' && (
              <CheckCircle2 className="h-5 w-5 text-status-successText shrink-0 mt-0.5" strokeWidth={1.75} />
            )}
            {toast.type === 'error' && (
              <AlertCircle className="h-5 w-5 text-status-errorText shrink-0 mt-0.5" strokeWidth={1.75} />
            )}
            {toast.type === 'info' && (
              <Info className="h-5 w-5 text-brand shrink-0 mt-0.5" strokeWidth={1.75} />
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-ink">{toast.title}</p>
              {toast.message && <p className="text-xs text-ink-secondary mt-0.5">{toast.message}</p>}
            </div>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              className="text-ink-muted hover:text-ink"
              aria-label="Close notification"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
