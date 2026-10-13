'use client';

import BacklogSectionShell from '@/components/command-center/backlog/BacklogSectionShell';
import { useCollapsible } from '@/components/command-center/backlog/useCollapsible';
import type { ReturnedJob, SendTarget } from '../_lib/types';
import WideTableScroller from './WideTableScroller';
import ReturnJobRow from './return-vehicles/ReturnJobRow';
import { RETURN_COL } from './return-vehicles/returnColumns';
import RunOrderA11y from './run-order/RunOrderA11y';
import RunOrderTh from './run-order/RunOrderTh';
import { withGrip } from './run-order/withGrip';
import { useSectionRunOrder } from '../_lib/useSectionRunOrder';

interface Props {
  jobs: ReturnedJob[];
  date: string;
  /** Reopen — status back to PENDING so the job returns to its slot panel. */
  handleSave: (id: string, key: string, value: string) => void;
  expandedId: string | null;
  setExpandedId: (id: string | null) => void;
  setSendTarget: (t: SendTarget | null) => void;
  /** Bump to force the panel open (Ready to return KPI tile click). */
  openSignal?: number;
}

const HEAD: { label: string; className?: string }[] = [
  { label: 'Vehicle', className: 'min-w-[7.5rem]' },
  { label: 'Company' },
  { label: 'Workshop', className: RETURN_COL.wide },
  { label: 'Job scope', className: RETURN_COL.scope },
  { label: 'CCR/SRT', className: RETURN_COL.ccr },
  { label: 'Slot' },
  { label: 'Status' },
  { label: 'By', className: RETURN_COL.wide },
  { label: 'Time' },
];

/**
 * Ready to return vehicles — jobs flagged READY_RETURN plus the day's
 * COMPLETED returns, in the CCE's run order (ranked first, then newest
 * first). Rows expand into the same job-detail panel as slot rows.
 */
export default function ReturnVehiclesSection({ jobs, date, handleSave, expandedId, setExpandedId, setSendTarget, openSignal = 0 }: Props) {
  const { collapsed, toggle } = useCollapsible(false, openSignal);
  const runOrder = useSectionRunOrder({ section: 'READY_RETURN', date, rows: jobs });
  return (
    <BacklogSectionShell
      id="return-vehicles"
      title="Ready to return vehicles"
      count={jobs.length}
      collapsed={collapsed}
      onToggle={toggle}
      empty={jobs.length === 0 ? 'Nothing here yet · Press Ready to return on a workshop row and the vehicle appears here' : null}
    >
      <RunOrderA11y api={runOrder} />
      <WideTableScroller className="rounded-b-lg" label="ready to return vehicles">
        <table data-reorder-list className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--color-warm-border)] bg-[var(--color-muted-bg)]">
              <RunOrderTh />
              {HEAD.map((h) => <th key={h.label} className={`label-th whitespace-nowrap px-3 py-2 text-left ${h.className ?? ''}`}>{h.label}</th>)}
              <th className="label-th px-3 py-2 text-right"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {runOrder.ordered.map((j, index) => {
              const expanded = expandedId === j.id;
              return (
                <ReturnJobRow
                  key={j.id}
                  job={j}
                  date={date}
                  expanded={expanded}
                  onToggle={() => setExpandedId(expanded ? null : j.id)}
                  handleSave={handleSave}
                  setSendTarget={setSendTarget}
                  reorder={withGrip(runOrder, runOrder.row(j, index), j.vehicleNumber ?? '')}
                />
              );
            })}
          </tbody>
        </table>
      </WideTableScroller>
    </BacklogSectionShell>
  );
}
