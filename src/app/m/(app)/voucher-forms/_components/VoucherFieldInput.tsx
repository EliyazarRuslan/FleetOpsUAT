'use client';

import { FUEL_LEVELS, EV_LEVELS } from '@/lib/vehicleVouchers/types';
import type { VoucherField, VoucherFieldValue } from '@/lib/vehicleVouchers/types';

interface VoucherFieldInputProps {
  field: VoucherField;
  value: VoucherFieldValue | undefined;
  /** Inline blank for selectDetail fields. */
  detail: string;
  onChange: (value: VoucherFieldValue) => void;
  onDetailChange: (value: string) => void;
  disabled?: boolean;
  /** Signed voucher — render the captured answer as text, not a control. */
  readOnly?: boolean;
}

const CHIP_BASE =
  'interactive min-h-[44px] rounded-lg border px-3 text-sm font-medium transition-colors';
const CHIP_ON = 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-charcoal)]';
const CHIP_OFF = 'border-[var(--color-warm-border)] bg-white text-neutral-600';

const INPUT_CLS =
  'interactive min-h-[44px] w-full rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-sm text-[var(--color-charcoal)] placeholder:text-neutral-400 focus:border-[var(--color-primary)] focus:outline-none disabled:bg-neutral-50 disabled:text-neutral-500';

function FieldLabel({ field }: { field: VoucherField }) {
  return (
    <span className="label-section mb-1.5 block">
      {field.label}
      {field.required && <span className="ml-1 text-[var(--color-danger)]">*</span>}
    </span>
  );
}

/** Text rendering of a captured value for the signed/read-only summary. */
function readOnlyText(field: VoucherField, value: VoucherFieldValue | undefined, detail: string): string {
  if (field.kind === 'checkbox') return value ? 'Yes' : 'No';
  const base = value === null || value === undefined || value === '' ? '—' : String(value);
  return detail ? `${base} — ${detail}` : base;
}

/**
 * One paper-voucher answer box, rendered as the fastest phone control for its
 * kind: printed option lists become tappable chips (the circling-with-a-pen
 * step disappears), the fuel scale becomes a filling gauge, counts become a
 * stepper. Free-entry boxes stay inputs at a 44px touch target.
 */
export default function VoucherFieldInput({
  field,
  value,
  detail,
  onChange,
  onDetailChange,
  disabled = false,
  readOnly = false,
}: VoucherFieldInputProps) {
  if (readOnly) {
    return (
      <div>
        <FieldLabel field={field} />
        <p className="text-sm text-[var(--color-charcoal)]">{readOnlyText(field, value, detail)}</p>
      </div>
    );
  }

  const text = typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);

  switch (field.kind) {
    case 'textarea':
      return (
        <div>
          <FieldLabel field={field} />
          <textarea
            value={text}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            rows={3}
            aria-label={field.label}
            className={`${INPUT_CLS} resize-y py-2`}
          />
        </div>
      );

    case 'text':
    case 'number':
    case 'date':
    case 'time':
      return (
        <div>
          <FieldLabel field={field} />
          <input
            type={field.kind === 'number' ? 'number' : field.kind}
            inputMode={field.kind === 'number' ? 'decimal' : undefined}
            value={text}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            aria-label={field.label}
            className={INPUT_CLS}
          />
        </div>
      );

    case 'checkbox':
      return (
        <button
          type="button"
          onClick={() => onChange(!value)}
          disabled={disabled}
          aria-pressed={value === true}
          className="interactive flex min-h-[44px] w-full items-center gap-3 rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-left disabled:opacity-60"
        >
          <span
            className={`flex size-5 shrink-0 items-center justify-center rounded border ${
              value
                ? 'border-[var(--color-primary)] bg-[var(--color-primary)]'
                : 'border-[var(--color-warm-border)] bg-white'
            }`}
          >
            {value === true && (
              <svg className="size-3.5 text-[var(--color-charcoal)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            )}
          </span>
          <span className="text-sm text-[var(--color-charcoal)]">{field.label}</span>
        </button>
      );

    case 'qty': {
      const count = typeof value === 'number' ? value : Number(text) || 0;
      const step = (delta: number) => onChange(Math.max(0, count + delta));
      return (
        <div>
          <FieldLabel field={field} />
          <div className="inline-flex items-stretch overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
            <button
              type="button"
              onClick={() => step(-1)}
              disabled={disabled || count === 0}
              aria-label={`Decrease ${field.label}`}
              className="interactive flex size-11 items-center justify-center text-lg text-neutral-600 disabled:opacity-40"
            >
              −
            </button>
            <span className="flex min-w-[3rem] items-center justify-center border-x border-[var(--color-warm-border)] text-base font-semibold tabular-nums text-[var(--color-charcoal)]">
              {count}
            </span>
            <button
              type="button"
              onClick={() => step(1)}
              disabled={disabled}
              aria-label={`Increase ${field.label}`}
              className="interactive flex size-11 items-center justify-center text-lg text-neutral-600 disabled:opacity-40"
            >
              +
            </button>
          </div>
        </div>
      );
    }

    case 'fuel': {
      const index = FUEL_LEVELS.indexOf(text as (typeof FUEL_LEVELS)[number]);
      return (
        <div>
          <FieldLabel field={field} />
          <div className="grid grid-cols-9 overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
            {FUEL_LEVELS.map((level, i) => {
              const lit = index >= 0 && i <= index;
              return (
                <button
                  key={level}
                  type="button"
                  // Re-tapping the selected level clears it — a mis-tap must
                  // be undoable without a value the form then insists on.
                  onClick={() => onChange(i === index ? null : level)}
                  disabled={disabled}
                  aria-pressed={i === index}
                  aria-label={`Fuel level ${level}`}
                  className={`interactive min-h-[44px] border-l border-[var(--color-warm-border)] text-[10px] font-semibold first:border-l-0 ${
                    lit
                      ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]'
                      : 'bg-white text-neutral-400'
                  } ${i === index ? 'ring-1 ring-inset ring-[var(--color-primary-dark)]' : ''}`}
                >
                  {level}
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    case 'ev':
      return (
        <div>
          <FieldLabel field={field} />
          <div className="flex flex-wrap gap-2">
            {EV_LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                // Re-tap clears — mis-taps must be undoable.
                onClick={() => onChange(text === level ? null : level)}
                disabled={disabled}
                aria-pressed={text === level}
                className={`${CHIP_BASE} ${text === level ? CHIP_ON : CHIP_OFF}`}
              >
                {level}
              </button>
            ))}
          </div>
        </div>
      );

    case 'select':
    case 'selectDetail': {
      const options = field.options ?? [];
      return (
        <div>
          <FieldLabel field={field} />
          <div className="flex flex-wrap gap-2">
            {options.map((option) => (
              <button
                key={option}
                type="button"
                // Re-tap clears — mis-taps must be undoable.
                onClick={() => onChange(text === option ? null : option)}
                disabled={disabled}
                aria-pressed={text === option}
                className={`${CHIP_BASE} ${text === option ? CHIP_ON : CHIP_OFF}`}
              >
                {option}
              </button>
            ))}
          </div>
          {field.kind === 'selectDetail' && (
            <input
              type="text"
              value={detail}
              onChange={(e) => onDetailChange(e.target.value)}
              disabled={disabled}
              placeholder={field.detailLabel ?? 'Details'}
              aria-label={`${field.label} — ${field.detailLabel ?? 'details'}`}
              className={`${INPUT_CLS} mt-2`}
            />
          )}
        </div>
      );
    }

    default:
      return null;
  }
}
