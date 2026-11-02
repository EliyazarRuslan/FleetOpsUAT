import React from 'react';
import { cn } from '@/lib/utils';

type ControlSize = 'sm' | 'md' | 'lg' | 'compact';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  inputSize?: ControlSize;
}

// Unified height scale — matches Button/Select/Textarea.
// compact: 28px (inline table cells only)
// sm: 32px, md: 36px (default), lg: 44px (mobile touch-target floor)
const sizeClasses: Record<ControlSize, string> = {
  compact: 'h-7 px-2.5 text-xs',
  sm: 'h-8 px-3 text-xs',
  md: 'h-9 px-3 text-sm',
  lg: 'h-11 px-3.5 text-sm',
};

export default function Input({
  label,
  error,
  hint,
  required,
  className,
  id,
  inputSize = 'md',
  readOnly,
  ...rest
}: InputProps) {
  const inputId = id ?? (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={inputId} className="label-th">
          {label}
          {required && <span className="ml-1 text-[var(--status-danger-fg)]">*</span>}
        </label>
      )}
      <input
        id={inputId}
        required={required}
        readOnly={readOnly}
        className={cn(
          'dashboard-control w-full rounded-lg border border-neutral-200 bg-surface-raised text-ink',
          'placeholder:text-neutral-400 transition-all duration-200',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1',
          sizeClasses[inputSize],
          // Muted, non-editable look — same pattern as the dashboard read-only fields.
          readOnly ? 'bg-neutral-50 text-neutral-600' : '',
          error ? 'border-[color-mix(in_srgb,var(--color-danger)_55%,var(--color-surface-raised))]' : '',
        )}
        {...rest}
      />
      {error && <p className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
      {hint && !error && <p className="text-xs text-neutral-400">{hint}</p>}
    </div>
  );
}
