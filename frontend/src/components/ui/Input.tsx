import React, { forwardRef, useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  description?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, description, error, required, id, type, className = '', ...props }, ref) => {
    const generatedId = useId();
    const inputId = id || props.name || generatedId;
    const isPassword = type === 'password';
    const [showPassword, setShowPassword] = useState(false);
    const effectiveType = isPassword ? (showPassword ? 'text' : 'password') : type;

    return (
      <div className="w-full">
        {label && (
          <label htmlFor={inputId} className="block text-[13px] font-medium text-ink mb-1.5">
            {label}
            {required && <span className="text-status-errorText ml-0.5">*</span>}
          </label>
        )}
        <div className="relative">
          <input
            ref={ref}
            id={inputId}
            type={effectiveType}
            className={`w-full h-10 px-3.5 rounded-md border bg-surface text-sm text-ink placeholder:text-ink-muted transition-colors focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand disabled:bg-surface-subtle disabled:text-ink-secondary disabled:cursor-not-allowed ${
              isPassword ? 'pr-10' : ''
            } ${error ? 'border-status-errorText focus:border-status-errorText focus:ring-status-errorText/20' : 'border-line-strong'} ${className}`}
            {...props}
          />
          {isPassword && (
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-ink-muted hover:text-ink focus:outline-none focus:ring-2 focus:ring-brand/20"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Eye className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
          )}
        </div>
        {description && !error && (
          <p className="mt-1 text-xs text-ink-secondary">{description}</p>
        )}
        {error && <p className="mt-1 text-xs text-status-errorText">{error}</p>}
      </div>
    );
  },
);
Input.displayName = 'Input';
