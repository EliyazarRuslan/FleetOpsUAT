import { FOCUS_RING } from './controlStates';
import { FieldShell } from './form/LockedAdornment';
import { LOCKED_SHELL_CLS } from './form/controlStyles';
import React from 'react';
import { cn } from '@/lib/utils';
import FieldLabel from './form/FieldLabel';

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
  const locked = rest.disabled || rest.readOnly;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label && <FieldLabel label={label} required={required} htmlFor={textareaId ?? ''} />}
      <FieldShell locked={locked} multiline>
        <textarea
          id={textareaId}
          rows={rows}
          required={required}
          className={cn(
            // Textarea is multi-line — row height is driven by `rows`, but per-line text size
            // and horizontal padding match the md (40px) control token for visual parity.
            'w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 py-2 text-sm text-ink',
            'kit-text-field placeholder:text-neutral-500 transition-colors resize-y',
            FOCUS_RING,
            locked && LOCKED_SHELL_CLS,
            error ? 'border-[color-mix(in_srgb,var(--color-danger)_55%,var(--color-surface-raised))]' : '',
          )}
          {...rest}
        />
      </FieldShell>
      {error && <p className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
    </div>
  );
}
