import React from 'react';
import { cn } from '@/lib/utils';

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  rows?: number;
  required?: boolean;
  className?: string;
}

export default function Textarea({
  label,
  error,
  rows = 3,
  required,
  className,
  id,
  ...rest
}: TextareaProps) {
  const textareaId = id ?? (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label
          htmlFor={textareaId}
          className="label-th"
        >
          {label}
          {required && <span className="ml-1 text-[var(--status-danger-fg)]">*</span>}
        </label>
      )}
      <textarea
        id={textareaId}
        rows={rows}
        required={required}
        className={cn(
          // Textarea is multi-line — row height is driven by `rows`, but per-line text size
          // and horizontal padding match the md (36px) control token for visual parity.
          'w-full rounded-lg border border-neutral-200 bg-surface-raised px-3 py-2 text-sm text-ink',
          'placeholder:text-neutral-400 transition-colors resize-y',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1',
          error ? 'border-[var(--status-danger-border)]' : '',
        )}
        {...rest}
      />
      {error && <p className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
    </div>
  );
}
