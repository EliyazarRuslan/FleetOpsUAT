'use client';

import { useState } from 'react';
import MonthPicker from '@/components/ui/MonthPicker';
import { todaySg } from '@/lib/sgTime';
import { DATE_PRESETS, detectPreset, fullMonthRange, presetRange, type DatePreset, type RangeState } from '../_lib/datePresets';
import SegmentedControl from './SegmentedControl';

interface Props {
  range: RangeState;
  onChange: (patch: RangeState) => void;
}

const DATE_INPUT_CLASS =
  'h-8 rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-2 text-sm text-ink focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

/** One `<input type=date>` with its own visible label. */
function DateField({ id, label, value, min, max, onChange }: {
  id: string;
  label: string;
  value: string;
  min?: string;
  max?: string;
  onChange: (v: string | undefined) => void;
}) {
  return (
    <span className="flex items-center gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-neutral-500">{label}</label>
      <input id={id} type="date" value={value} min={min} max={max} onChange={(e) => onChange(e.target.value || undefined)} className={DATE_INPUT_CLASS} />
    </span>
  );
}

/**
 * One date-range control: preset pills, with "Full month" revealing a month
 * picker and "Custom" revealing labelled From / To inputs. Every preset writes
 * the same `month` / `from` / `to` params the API reads.
 */
export default function DateRangeControl({ range, onChange }: Props) {
  const [customOpen, setCustomOpen] = useState(false);
  const today = todaySg();
  const preset = customOpen ? 'custom' : detectPreset(range, today);

  const pick = (next: DatePreset) => {
    setCustomOpen(next === 'custom');
    if (next !== 'custom') onChange(presetRange(next, range, today));
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <SegmentedControl<DatePreset> options={DATE_PRESETS} value={preset} onChange={pick} ariaLabel="Date range" />
      {preset === 'full' && (
        <MonthPicker id="dash-month" month={range.month} onChange={(month) => onChange(fullMonthRange(month))} />
      )}
      {preset === 'custom' && (
        <span className="flex flex-wrap items-center gap-2">
          <DateField id="dash-from" label="From" value={range.from ?? ''} max={range.to} onChange={(from) => onChange({ ...range, from })} />
          <DateField id="dash-to" label="To" value={range.to ?? ''} min={range.from} onChange={(to) => onChange({ ...range, to })} />
        </span>
      )}
    </div>
  );
}
