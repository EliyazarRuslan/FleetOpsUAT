'use client';

import Button from '@/components/ui/Button';
import MonthPicker from '@/components/ui/MonthPicker';
import type { Cat, Grain } from '@/lib/managementDashboard/types';
import { CAT_OPTIONS, GRAIN_OPTIONS, type DashState } from '../_lib/dashUrl';
import LiveDot from './LiveDot';
import SegmentedControl from './SegmentedControl';
import { todaySg, addDaysIso } from '@/lib/sgTime';
import { shiftMonth } from '@/lib/monthUtils';

interface Props {
  state: DashState;
  onChange: (patch: Partial<DashState>) => void;
  updatedAt?: number;
  fetching?: boolean;
}

const DATE_INPUT_CLASS =
  'h-8 rounded-lg border border-[var(--color-warm-border)] bg-white px-2 text-xs font-medium text-charcoal focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20';

/** One `<input type=date>` with its own visible label. */
function DateField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <span className="flex items-center gap-1.5">
      <label htmlFor={id} className="text-3xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">{label}</label>
      <input id={id} type="date" value={value} onChange={(e) => onChange(e.target.value)} className={DATE_INPUT_CLASS} />
    </span>
  );
}

/**
 * The one filter row every band reads. All state lives in the URL, so the bar
 * only ever reports a patch upward — the page owns the router write.
 */
export default function DashFilterBar({ state, onChange, updatedAt, fetching }: Props) {
  const monthOnly = state.tab === 'incentives';
  const hasRange = Boolean(state.from || state.to);
  const today = todaySg();
  const monthStart = `${state.month}-01`;
  const monthEnd = addDaysIso(`${shiftMonth(state.month, 1)}-01`, -1);

  return (
    <div className="card flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
      <MonthPicker id="dash-month" month={state.month} onChange={(month) => onChange({ month, from: undefined, to: undefined })} />

      {monthOnly ? (
        <p className="text-xs text-neutral-500">Incentives always cover a whole month and both categories.</p>
      ) : (
        <>
          <SegmentedControl<Grain>
            options={GRAIN_OPTIONS}
            value={state.grain}
            onChange={(grain) => onChange({ grain })}
            ariaLabel="Time grain"
          />
          <SegmentedControl<Cat>
            options={CAT_OPTIONS}
            value={state.cat}
            onChange={(cat) => onChange({ cat })}
            ariaLabel="Job category"
          />
          <div className="flex flex-wrap items-center gap-2">
            {state.month === today.slice(0, 7) && <Button variant="ghost" size="sm" onClick={() => onChange({ from: monthStart, to: today })} aria-pressed={state.from === monthStart && state.to === today}>Month to date</Button>}
            <Button variant="ghost" size="sm" onClick={() => onChange({ from: monthStart, to: monthEnd })} aria-pressed={(!hasRange) || (state.from === monthStart && state.to === monthEnd)}>Full month</Button>
            <DateField id="dash-from" label="From" value={state.from ?? ''} onChange={(from) => onChange({ from: from || undefined })} />
            <DateField id="dash-to" label="To" value={state.to ?? ''} onChange={(to) => onChange({ to: to || undefined })} />
            {hasRange && (
              <Button variant="ghost" size="sm" onClick={() => onChange({ from: undefined, to: undefined })}>Reset dates</Button>
            )}
          </div>
        </>
      )}

      <div className="ml-auto">
        <LiveDot updatedAt={updatedAt} fetching={fetching} />
      </div>
    </div>
  );
}
