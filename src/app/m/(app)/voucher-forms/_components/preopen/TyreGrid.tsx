'use client';

import { useState } from 'react';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { VoucherFieldValue, VoucherFormData } from '@/lib/vehicleVouchers/types';
import { ALL_WHEELS, parseDot, tyreFlags, WHEEL_LABEL, type TyreFlag, type Wheel } from '@/lib/preopen/tyres';
import { LEGAL_TREAD_MM } from '@/lib/preopen/types';
import { CHIP_BASE, CHIP_OFF, CHIP_ON, INPUT_CLS } from '../voucherFieldKinds';
import { usePreopenConfig, type PreopenConfig } from './usePreopenConfig';

/** The template's section key — the grid reads and writes `tyres.<field>` flat keys. */
const SECTION = 'tyres';
const DOT_HINT = 'Enter week + year, e.g. 2423';
const SIDEWALL_OPTIONS = [
  ['OK', 'OK'],
  ['DAMAGED', 'Damaged'],
] as const;

const ROW_CLS = 'min-w-0 border-t border-[var(--color-warm-border)] pt-3 first:border-t-0 first:pt-0';

type Tone = 'warning' | 'danger';

const TONE_CLS: Readonly<Record<Tone, string>> = {
  warning: 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]',
  danger: 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]',
};

interface TyreGridProps {
  data: VoucherFormData;
  onChange: (key: string, value: VoucherFieldValue) => void;
  disabled?: boolean;
  /** Signed / issued voucher — answers as text. */
  readOnly?: boolean;
  /** Clock for the DOT age flag; tests pin it. Defaults to the mount time. */
  now?: Date;
}

interface WheelValues {
  dot: string;
  tread: string;
  sidewall: string;
}

const keyOf = (field: string, wheel: Wheel) => voucherFieldValueKey(SECTION, `${field}${wheel}`);

function asText(value: VoucherFieldValue | undefined): string {
  if (typeof value === 'string') return value;
  return value === null || value === undefined ? '' : String(value);
}

function wheelValues(data: VoucherFormData, wheel: Wheel): WheelValues {
  return {
    dot: asText(data[keyOf('dot', wheel)]),
    tread: asText(data[keyOf('tread', wheel)]),
    sidewall: asText(data[keyOf('sidewall', wheel)]),
  };
}

function flagChip(flag: TyreFlag, config: PreopenConfig): { label: string; tone: Tone } {
  switch (flag) {
    case 'AGE':
      return { label: `Over ${config.tyreMaxAgeYears} years`, tone: 'warning' };
    case 'LEGAL':
      return { label: `Below legal ${LEGAL_TREAD_MM} mm`, tone: 'danger' };
    case 'REPLACE_SOON':
      return { label: `Replace soon (< ${config.treadReplaceMm} mm)`, tone: 'warning' };
    case 'SIDEWALL':
      return { label: 'Sidewall damaged', tone: 'danger' };
  }
}

interface AdvisoryProps {
  values: WheelValues;
  config: PreopenConfig;
  now: Date;
}

/** Advisory chips and the invalid-DOT hint. Advisory only — the sign gate owns completeness. */
function Advisories({ values, config, now }: AdvisoryProps) {
  const flags = tyreFlags(values, { now, maxAgeYears: config.tyreMaxAgeYears, replaceMm: config.treadReplaceMm });
  const badDot = values.dot.trim() !== '' && parseDot(values.dot, now) === null;
  if (flags.length === 0 && !badDot) return null;
  return (
    <div className="col-span-2 flex flex-wrap items-center gap-1.5">
      {flags.map((flag) => {
        const { label, tone } = flagChip(flag, config);
        return (
          <span key={flag} data-tone={tone} className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${TONE_CLS[tone]}`}>
            {label}
          </span>
        );
      })}
      {badDot && <span className="text-xs text-[var(--status-danger-fg)]">{DOT_HINT}</span>}
    </div>
  );
}

interface WheelRowProps extends AdvisoryProps {
  wheel: Wheel;
  onChange: TyreGridProps['onChange'];
  disabled: boolean;
}

function SidewallChips({ wheel, values, onChange, disabled }: Omit<WheelRowProps, 'config' | 'now'>) {
  return (
    <div className="col-span-2 flex gap-2">
      {SIDEWALL_OPTIONS.map(([value, label]) => {
        const on = values.sidewall === value;
        return (
          <button
            key={value}
            type="button"
            // Re-tap clears — mis-taps must be undoable.
            onClick={() => onChange(keyOf('sidewall', wheel), on ? null : value)}
            disabled={disabled}
            aria-pressed={on}
            className={`${CHIP_BASE} flex-1 ${on ? CHIP_ON : CHIP_OFF}`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

function WheelInputs({ wheel, values, onChange, disabled }: Omit<WheelRowProps, 'config' | 'now'>) {
  const name = WHEEL_LABEL[wheel];
  return (
    <>
      <input
        type="text"
        inputMode="numeric"
        maxLength={4}
        pattern="[0-9]{4}"
        placeholder="DOT WWYY"
        value={values.dot}
        onChange={(e) => onChange(keyOf('dot', wheel), e.target.value.replace(/\D/g, ''))}
        disabled={disabled}
        aria-label={`${name} DOT (WWYY)`}
        className={`${INPUT_CLS} font-mono tabular-nums`}
      />
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step="0.1"
        placeholder="Tread mm"
        value={values.tread}
        onChange={(e) => onChange(keyOf('tread', wheel), e.target.value)}
        disabled={disabled}
        aria-label={`${name} tread mm`}
        className={`${INPUT_CLS} tabular-nums`}
      />
    </>
  );
}

function WheelRow({ config, now, ...row }: WheelRowProps) {
  return (
    <fieldset className={ROW_CLS}>
      <legend className="label-section mb-1.5">{WHEEL_LABEL[row.wheel]}</legend>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        <WheelInputs {...row} />
        <SidewallChips {...row} />
        <Advisories values={row.values} config={config} now={now} />
      </div>
    </fieldset>
  );
}

const shown = (text: string, suffix = '') => (text.trim() === '' ? '—' : `${text}${suffix}`);
const sidewallLabel = (value: string) => SIDEWALL_OPTIONS.find(([v]) => v === value)?.[1] ?? shown(value);

function ReadOnlyRow({ wheel, values, config, now }: AdvisoryProps & { wheel: Wheel }) {
  const cells: [string, string][] = [
    ['DOT', shown(values.dot)],
    ['Tread', shown(values.tread, ' mm')],
    ['Sidewall', sidewallLabel(values.sidewall)],
  ];
  return (
    <fieldset className={ROW_CLS}>
      <legend className="label-section mb-1.5">{WHEEL_LABEL[wheel]}</legend>
      <dl className="grid grid-cols-3 gap-2">
        {cells.map(([term, text]) => (
          <div key={term}>
            <dt className="text-xs text-neutral-500">{term}</dt>
            <dd className="text-sm text-[var(--color-charcoal)]">{text}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-1.5 grid grid-cols-2">
        <Advisories values={values} config={config} now={now} />
      </div>
    </fieldset>
  );
}

/**
 * Pre-open tyres as one row per wheel (FL, FR, RL, RR, Spare): DOT week/year,
 * tread depth and a sidewall OK / Damaged pair, with advisory flags from the
 * served thresholds. Reads and writes the template's own flat keys
 * (`tyres.dotFL` …), so the PDF, progress, drafts and read-only view are
 * unchanged.
 */
export default function TyreGrid({ data, onChange, disabled = false, readOnly = false, now: nowProp }: TyreGridProps) {
  const config = usePreopenConfig();
  const [mountedAt] = useState(() => new Date());
  const now = nowProp ?? mountedAt;
  return (
    <div className="space-y-3 p-4 pl-5">
      {ALL_WHEELS.map((wheel) => {
        const values = wheelValues(data, wheel);
        return readOnly ? (
          <ReadOnlyRow key={wheel} wheel={wheel} values={values} config={config} now={now} />
        ) : (
          <WheelRow key={wheel} wheel={wheel} values={values} config={config} now={now} onChange={onChange} disabled={disabled} />
        );
      })}
    </div>
  );
}
