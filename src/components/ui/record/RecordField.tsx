'use client';

import type { ReactNode } from 'react';
import { LockedOverlay } from '../form/LockedAdornment';
import { LOCKED_SHELL_CLS } from '../form/controlStyles';
import { cn } from '@/lib/utils';
import { fmtDisplayDate, fmtDisplayDateTime, isMissing } from '@/lib/display';

export type RecordFieldKind = 'text' | 'date' | 'datetime' | 'mono' | 'multiline';

export interface RecordFieldProps {
  label: string;
  /** Read-only value. Omit when `children` supplies an editor. */
  value?: unknown;
  kind?: RecordFieldKind;
  /** Editor/control (EditCell, EditDate…). When present, value/kind are ignored. */
  children?: ReactNode;
  /** Locked read-only box (the Fleet detail treatment). */
  readOnlyBox?: boolean;
  /** Placeholder tokens treated as missing for this field. Default none — see `FLEET_MISSING_TOKENS`. */
  missingTokens?: readonly string[];
  /** Render nothing when the value is missing (Fleet read-only cells that already hid). */
  hideWhenMissing?: boolean;
  span?: 1 | 2 | 'full';
  /** 'dialog' uses the larger quick-view text size. */
  density?: 'inline' | 'dialog';
  /** Label classes; default the record label (`label-th`: 12/16 500, sentence case). */
  labelClass?: string;
  className?: string;
}

const SPAN: Record<NonNullable<RecordFieldProps['span']>, string> = {
  1: '',
  2: 'sm:col-span-2',
  full: 'col-span-full',
};

/** v2 values: 13/18 in records, 14/20 in the quick-view dialog. */
const VALUE_TEXT = {
  inline: 'text-sm leading-[1.125rem] text-ink',
  dialog: 'text-base text-ink',
} as const;

/** Match the 40px control while allowing long values to wrap. */
const BOX = cn(
  'kit-record-value min-h-10 w-full rounded-md border border-[var(--color-control-border)] px-3 py-2 text-sm leading-[1.125rem]',
  LOCKED_SHELL_CLS,
);

/** The em dash for a missing value, with a spoken name so readers don't hear "em dash". */
export function MissingValue({ source }: { source?: string }) {
  return (
    <span title={source ? `Source value: ${source}` : undefined}>
      <span aria-hidden="true" className="text-neutral-400">—</span>
      <span className="sr-only">Not recorded</span>
    </span>
  );
}

function formatValue(value: unknown, kind: RecordFieldKind): string {
  if (kind === 'date') return fmtDisplayDate(value, '');
  if (kind === 'datetime') return fmtDisplayDateTime(value, '');
  return String(value).trim();
}

/**
 * Label-above-value field for record detail surfaces. Read-only values wrap
 * (never clipped), dates format as "2 Nov 2026", and a missing value shows
 * an em dash. Editors are passed as `children` and rendered untouched.
 * Must sit inside `RecordFieldGrid` (renders the dt/dd pair).
 */
export function RecordField({
  label,
  value,
  kind = 'text',
  children,
  readOnlyBox = false,
  missingTokens = [],
  hideWhenMissing = false,
  span = 1,
  density = 'inline',
  labelClass = 'label-th',
  className,
}: RecordFieldProps) {
  const hasEditor = children !== undefined;
  // A value that formats to '' (e.g. an invalid Date) is missing too — never an empty box.
  const text = hasEditor || isMissing(value, missingTokens) ? '' : formatValue(value, kind);
  const missing = !hasEditor && text === '';
  if (missing && hideWhenMissing) return null;

  const locked = readOnlyBox && !hasEditor;
  const valueClass = cn(
    'block min-w-0 break-words [overflow-wrap:anywhere]',
    !locked && 'mt-1.5',
    readOnlyBox ? BOX : VALUE_TEXT[density],
    kind === 'multiline' && 'whitespace-pre-wrap',
    kind === 'mono' && 'font-mono',
  );
  const source = missing && typeof value === 'string' && value.trim() ? value.trim() : undefined;

  return (
    <div className={cn('min-w-0', SPAN[span], className)}>
      <dt className={labelClass}>{label}</dt>
      <dd className={cn('min-w-0', locked && 'relative mt-1.5 w-full')} data-locked={locked || undefined}>
        {hasEditor ? (
          <div className="mt-1.5 min-w-0">{children}</div>
        ) : (
          <span className={valueClass}>{missing ? <MissingValue source={source} /> : text}</span>
        )}
        {locked && <LockedOverlay />}
      </dd>
    </div>
  );
}

const COLS = {
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3',
  /** Dense quick-view grid (production's modal standard): 2 columns on phones, 3 from `sm`. */
  'dense-3': 'grid-cols-2 sm:grid-cols-3',
} as const;

/** Responsive description-list grid: 1 column on phones, up to `cols` from `sm`/`md` (or the dense quick-view grid). */
export function RecordFieldGrid({ cols = 2, className, children }: { cols?: keyof typeof COLS; className?: string; children: ReactNode }) {
  return <dl className={cn('grid min-w-0 gap-3 [&>*]:min-w-0', COLS[cols], className)}>{children}</dl>;
}
