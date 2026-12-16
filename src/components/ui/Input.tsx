import { FOCUS_RING } from './controlStates';
import { FieldShell } from './form/LockedAdornment';
import { LOCKED_SHELL_CLS } from './form/controlStyles';
import React from 'react';
import { cn } from '@/lib/utils';
import FieldLabel from './form/FieldLabel';

type ControlSize = 'sm' | 'dense' | 'md' | 'lg' | 'compact';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  /** Unit in brackets after the label, e.g. "km" or "SGD". */
  unit?: string;
  className?: string;
  inputSize?: ControlSize;
}

// Unified height scale — matches Button/Select/Textarea.
// compact: 28px (inline table cells only)
// sm: 32px, md: 40px (44px on dashboard phones), lg: 44px
const sizeClasses: Record<ControlSize, string> = {
  compact: 'h-7 px-2.5 [--field-padding:0.625rem] text-xs',
  sm: 'h-8 px-3 text-xs',
  dense: 'h-9 px-3 text-sm',
  md: 'h-10 dashboard:min-h-11 dashboard:md:min-h-10 px-3 text-sm',
  lg: 'h-11 px-3.5 dashboard:px-4 dashboard:[--field-padding:1rem] text-sm',
};

export default function Input({
  label,
  error,
  hint,
  required,
  className,
  id,
  inputSize = 'md',
  unit,
  readOnly,
  ...rest
}: InputProps) {
  const inputId = id ?? (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);
  const locked = rest.disabled || readOnly;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && <FieldLabel label={label} unit={unit} required={required} htmlFor={inputId ?? ''} />}
      <FieldShell locked={locked}>
        <input
          id={inputId}
          required={required}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          readOnly={readOnly}
          className={cn(
            'dashboard-control w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised text-ink',
            'kit-text-field placeholder:text-neutral-500 transition-all duration-200',
            FOCUS_RING,
            sizeClasses[inputSize],
            locked && LOCKED_SHELL_CLS,
            error ? 'border-[color-mix(in_srgb,var(--color-danger)_55%,var(--color-surface-raised))]' : '',
          )}
          {...rest}
        />
      </FieldShell>
      {error && <p className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
      {hint && !error && <p className="text-xs text-neutral-500">{hint}</p>}
    </div>
  );
}
