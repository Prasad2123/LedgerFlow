import React, { forwardRef, useId } from 'react';

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, required, id, className = '', ...props }, ref) => {
    const generatedId = useId();
    const fieldId = id || props.name || generatedId;
    return (
      <div className="w-full">
        {label && (
          <label htmlFor={fieldId} className="block text-xs font-medium text-ink mb-1">
            {label}
            {required && <span className="text-status-errorText ml-0.5">*</span>}
          </label>
        )}
        <textarea
          ref={ref}
          id={fieldId}
          className={`w-full min-h-[84px] p-3 rounded-md border bg-surface text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand ${
            error ? 'border-status-errorText' : 'border-line-strong'
          } ${className}`}
          {...props}
        />
        {error && <p className="mt-1 text-xs text-status-errorText">{error}</p>}
      </div>
    );
  },
);
Textarea.displayName = 'Textarea';
