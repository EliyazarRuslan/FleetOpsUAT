'use client';

import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

const LABEL = 'text-mobile-label font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-600';
const CONTROL =
  'w-full rounded-lg border bg-white px-3 text-mobile-body text-charcoal placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1 disabled:bg-neutral-50 disabled:text-neutral-600';
const borderFor = (error?: string) =>
  error ? 'border-[color-mix(in_srgb,var(--color-danger)_60%,white)]' : 'border-[var(--color-warm-border)]';

interface FieldShellProps {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}

function FieldShell({ id, label, required, hint, error, children }: FieldShellProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
        {required && <span className="sr-only"> (required)</span>}
        {required && <span aria-hidden className="ml-1 text-[var(--color-danger)]">*</span>}
      </label>
      {children}
      {error && <p id={`${id}-error`} className="text-mobile-support text-[var(--color-danger)]">{error}</p>}
      {hint && !error && <p id={`${id}-hint`} className="text-mobile-support text-neutral-600">{hint}</p>}
    </div>
  );
}

const describedBy = (id: string, error?: string, hint?: string) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined;

interface TextFieldProps {
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  type?: 'text' | 'tel' | 'email' | 'date' | 'datetime-local' | 'url' | 'number';
  inputMode?: 'text' | 'tel' | 'email' | 'numeric' | 'url';
  autoComplete?: string;
  required?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  /** id of a <datalist> with suggestions. */
  list?: string;
}

export function TextField({ label, value, onChange, type = 'text', required, hint, error, ...rest }: TextFieldProps) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} required={required} hint={hint} error={error}>
      <input
        id={id}
        type={type}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-required={required || undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={cn(CONTROL, 'min-h-11', borderFor(error))}
        {...rest}
      />
    </FieldShell>
  );
}

interface AreaFieldProps {
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  rows?: number;
  required?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
  maxLength?: number;
}

export function AreaField({ label, value, onChange, rows = 4, required, hint, error, disabled, maxLength }: AreaFieldProps) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} required={required} hint={hint} error={error}>
      <textarea
        id={id}
        rows={rows}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={cn(CONTROL, 'py-2', borderFor(error))}
      />
    </FieldShell>
  );
}

export interface ChoiceOption<T extends string | boolean> {
  value: T;
  label: string;
}

interface ChoiceFieldProps<T extends string | boolean> {
  label: string;
  options: ReadonlyArray<ChoiceOption<T>>;
  value: T | undefined;
  onChange: (value: T) => void;
  required?: boolean;
  error?: string;
  disabled?: boolean;
}

/** One-tap choice (radio group) with 44px targets — used for every tick-box row of the paper form. */
export function ChoiceField<T extends string | boolean>({ label, options, value, onChange, required, error, disabled }: ChoiceFieldProps<T>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <span id={id} className={LABEL}>
        {label}
        {required && <span aria-hidden className="ml-1 text-[var(--color-danger)]">*</span>}
      </span>
      <div role="radiogroup" aria-labelledby={id} aria-required={required || undefined} className="flex flex-wrap gap-2">
        {options.map((opt) => {
          const selected = value === opt.value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(opt.value)}
              className={cn(
                'interactive min-h-11 min-w-[4.5rem] flex-1 rounded-lg border px-3 text-mobile-support font-semibold',
                selected
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-charcoal'
                  : 'border-[var(--color-warm-border)] bg-white text-neutral-700',
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {error && <p className="text-mobile-support text-[var(--color-danger)]">{error}</p>}
    </div>
  );
}

const YES_NO: ReadonlyArray<ChoiceOption<boolean>> = [
  { value: true, label: 'Yes' },
  { value: false, label: 'No' },
];

interface YesNoFieldProps {
  label: string;
  value: boolean | undefined;
  onChange: (value: boolean) => void;
  required?: boolean;
  error?: string;
  disabled?: boolean;
}

export function YesNoField(props: YesNoFieldProps) {
  return <ChoiceField {...props} options={YES_NO} />;
}

interface NricFieldProps {
  label: string;
  value: string | undefined;
  mask: string | undefined;
  onChange: (value: string) => void;
  required?: boolean;
  error?: string;
  disabled?: boolean;
}

/**
 * NRIC / FIN entry. The phone never shows a stored NRIC in full — only its
 * mask; typing replaces it. A typed value stays in memory until it is saved.
 */
export function NricField({ label, value, mask, onChange, required, error, disabled }: NricFieldProps) {
  const hint = mask && !value ? `On file: ${mask}. Type to replace it.` : 'Kept on this phone only until it is saved.';
  return (
    <TextField
      label={label}
      value={value}
      onChange={(v) => onChange(v.toUpperCase().replace(/\s+/g, ''))}
      autoComplete="off"
      inputMode="text"
      maxLength={9}
      placeholder={mask || 'S1234567D'}
      required={required && !mask}
      hint={hint}
      error={error}
      disabled={disabled}
    />
  );
}

interface CardProps {
  title: string;
  onRemove?: () => void;
  removeLabel?: string;
  children: ReactNode;
}

/** One repeating card (third party, passenger, injured person). */
export function PersonCard({ title, onRemove, removeLabel, children }: CardProps) {
  return (
    <section aria-label={title} className="card flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 text-mobile-body font-semibold text-charcoal">{title}</h3>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="interactive min-h-11 rounded-lg px-3 text-mobile-support font-semibold text-[var(--color-danger)]"
          >
            {removeLabel ?? 'Remove'}
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

interface AddButtonProps {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

export function AddButton({ label, onClick, disabled }: AddButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="interactive min-h-11 w-full rounded-lg border border-dashed border-[var(--color-warm-border)] bg-white px-4 text-mobile-support font-semibold text-charcoal disabled:opacity-50"
    >
      + {label}
    </button>
  );
}
