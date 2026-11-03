import React from 'react';
import { cn } from '@/lib/utils';
import FieldLabel from './form/FieldLabel';

interface FieldProps {
  /** Label text displayed above the control */
  label?: string;
  /** HTML for attribute linking label to control */
  htmlFor?: string;
  /** Error message displayed below the control in red */
  error?: string;
  /** Hint text displayed below the control (hidden when error is present) */
  hint?: string;
  /** Show required indicator (*) after label */
  required?: boolean;
  /** Unit in brackets after the label, e.g. "km" or "SGD". */
  unit?: string;
  /** Compact mode reduces spacing for dense forms */
  compact?: boolean;
  /** The form control (Input, Select, Textarea, etc.) */
  children: React.ReactNode;
  className?: string;
}

export default function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  unit,
  compact,
  children,
  className,
}: FieldProps) {
  return (
    <div className={cn('flex flex-col', compact ? 'gap-1' : 'gap-1.5', className)}>
      {label && <FieldLabel label={label} unit={unit} required={required} htmlFor={htmlFor ?? ''} />}
      {children}
      {error && <p className="text-xs text-[var(--status-danger-fg)]">{error}</p>}
      {hint && !error && <p className="text-xs text-neutral-500">{hint}</p>}
    </div>
  );
}
