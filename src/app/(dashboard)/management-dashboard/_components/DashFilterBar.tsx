'use client';

import MonthPicker from '@/components/ui/MonthPicker';
import type { Cat, Grain } from '@/lib/managementDashboard/types';
import { CAT_OPTIONS, GRAIN_OPTIONS, type DashState } from '../_lib/dashUrl';
import DateRangeControl from './DateRangeControl';
import LiveDot from './LiveDot';
import SegmentedControl from './SegmentedControl';

interface Props {
  state: DashState;
  onChange: (patch: Partial<DashState>) => void;
  updatedAt?: number;
  fetching?: boolean;
}

/** Date range, grouping and category — the controls every windowed band reads. */
function WindowControls({ state, onChange }: Pick<Props, 'state' | 'onChange'>) {
  return (
    <>
      <DateRangeControl range={{ month: state.month, from: state.from, to: state.to }} onChange={onChange} />
      <span className="flex items-center gap-2">
        <span className="text-xs font-medium text-neutral-500" aria-hidden>Group by</span>
        <SegmentedControl<Grain> options={GRAIN_OPTIONS} value={state.grain} onChange={(grain) => onChange({ grain })} ariaLabel="Group by" />
      </span>
      <SegmentedControl<Cat> options={CAT_OPTIONS} value={state.cat} onChange={(cat) => onChange({ cat })} ariaLabel="Job category" />
    </>
  );
}

/**
 * The one filter row every band reads. All state lives in the URL, so the bar
 * only ever reports a patch upward — the page owns the router write.
 */
export default function DashFilterBar({ state, onChange, updatedAt, fetching }: Props) {
  const monthOnly = state.tab === 'incentives';

  return (
    <div className="card flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
      {monthOnly ? (
        <>
          <MonthPicker id="dash-month" month={state.month} onChange={(month) => onChange({ month, from: undefined, to: undefined })} />
          <p className="text-sm text-neutral-500">Incentives always cover a whole month and both categories.</p>
        </>
      ) : (
        <WindowControls state={state} onChange={onChange} />
      )}
      <div className="ml-auto">
        <LiveDot updatedAt={updatedAt} fetching={fetching} />
      </div>
    </div>
  );
}
