'use client';

import { cn } from '@/lib/utils';

/**
 * Small form controls that mirror the native Compose components
 * (`CheckboxRow`, `YesNoRadioRow`) used by the breakdown form. Kept here so the
 * three section components share one implementation.
 */

interface CheckboxRowProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** Mirrors native `CheckboxRow`: a full-width tappable label + checkbox. */
export function CheckboxRow({ label, checked, onChange, disabled }: CheckboxRowProps) {
  return (
    <label
      className={cn(
        'flex w-full cursor-pointer items-center gap-3 rounded-lg border border-neutral-200 bg-white px-3 py-2.5',
        'transition-colors hover:border-[var(--color-primary)]',
        disabled && 'cursor-not-allowed opacity-60',
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 shrink-0 rounded border-neutral-300 text-[var(--color-primary)] focus-visible:ring-2 focus-visible:ring-charcoal"
      />
      <span className="text-sm text-neutral-800">{label}</span>
    </label>
  );
}

interface YesNoRadioRowProps {
  label: string;
  value: boolean | null;
  onChange: (value: boolean) => void;
  required?: boolean;
  error?: string;
  disabled?: boolean;
}

/**
 * Mirrors native `YesNoRadioRow`: a tri-valued (null = unanswered) Yes/No pair
 * so submit can gate on whether the question was answered.
 */
export function YesNoRadioRow({
  label,
  value,
  onChange,
  required,
  error,
  disabled,
}: YesNoRadioRowProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="label-th">
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </span>
      <div className="flex items-center gap-3">
        {[
          { label: 'Yes', val: true },
          { label: 'No', val: false },
        ].map((opt) => {
          const selected = value === opt.val;
          return (
            <button
              key={opt.label}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => onChange(opt.val)}
              className={cn(
                'flex h-11 min-w-[5rem] flex-1 items-center justify-center rounded-md border text-sm font-medium transition-colors',
                selected
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
                  : 'border-neutral-200 bg-white text-neutral-700 hover:border-[var(--color-primary)]',
                disabled && 'cursor-not-allowed opacity-60',
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
