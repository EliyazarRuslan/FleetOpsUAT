import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import FieldLabel from './FieldLabel';

interface FormFieldProps {
  /** Sentence-case label. */
  label: string;
  /** id of the control inside (label `htmlFor`). Omit for grouped controls and pass `labelId`. */
  htmlFor?: string;
  /** id put on the label so a group can use aria-labelledby. */
  labelId?: string;
  /** Unit in brackets after the label: "km", "SGD". */
  unit?: string;
  required?: boolean;
  /** Help text under the control; hidden while an error shows. */
  hint?: ReactNode;
  /** Inline error under the control. */
  error?: string | null;
  className?: string;
  children: ReactNode;
}

/**
 * Wrapper for any form control: label (+unit, +required marker), control,
 * then a hint or an error. Use it around custom controls (Combobox, toggles,
 * date fields); Input/Textarea/Select take the same props directly.
 */
export default function FormField({
  label, htmlFor, labelId, unit, required, hint, error, className, children,
}: FormFieldProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <FieldLabel label={label} unit={unit} required={required} htmlFor={htmlFor} id={labelId} />
      {children}
      {error ? (
        <p className="text-xs text-[var(--status-danger-fg)]" role="alert">{error}</p>
      ) : hint ? (
        <p className="text-xs text-neutral-500">{hint}</p>
      ) : null}
    </div>
  );
}
