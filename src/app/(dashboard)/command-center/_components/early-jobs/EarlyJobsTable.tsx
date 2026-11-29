'use client';

import { cn } from '@/lib/utils';
import { fmtSgTime } from '@/lib/sgTime';
import { earlyJobPays } from '@/lib/claims/earlyStart';
import type { EarlyJobItem } from '../../_lib/earlyJobs';
import { fmtSgd } from '../../_lib/plannerDisplay';
import { EarlyJobClosedChip, EarlyJobControls, EarlyJobStateChip } from './EarlyJobActions';
import type { EarlyJobRows } from './useEarlyJobRows';

const TH = 'whitespace-nowrap px-3 py-2 text-left';
const TD = 'px-3 py-2.5 align-top';

/** Depart verdict, the phone's own time for an offline tap (so Traffic can judge a restore), then Start. */
function DepartCell({ item }: { item: EarlyJobItem }) {
  return (
    <>
      <span className="block whitespace-nowrap text-neutral-700">
        {item.departedAt ? `${fmtSgTime(item.departedAt)}${item.departLabel ? ` · ${item.departLabel}` : ''}` : 'Not departed yet'}
      </span>
      {item.departReportedAt && (
        <span className="block font-medium text-[var(--status-warning-fg)]">phone says {fmtSgTime(item.departReportedAt)}</span>
      )}
      {item.startedAt && <span className="block text-neutral-500">Start {fmtSgTime(item.startedAt)}</span>}
    </>
  );
}

function EarlyJobTableRow({ item, amount, rows }: { item: EarlyJobItem; amount: number; rows: EarlyJobRows }) {
  const who = item.ccrName ?? item.ccrEmail;
  const pays = earlyJobPays(item.state);
  return (
    <tr className={cn(item.state === 'LATE' && 'bg-[color-mix(in_srgb,var(--status-warning-bg)_35%,var(--color-surface-raised))]')}>
      <td className={`${TD} pl-4`}>
        <span className="block whitespace-nowrap font-semibold tabular-nums text-ink">{item.vehicleNumber ?? '—'}</span>
        {item.jobRef && <span className="block whitespace-nowrap text-neutral-500">{item.jobRef}</span>}
      </td>
      <td className={TD}>{who ? <span className="text-neutral-700">{who}</span> : <span className="cc-missing whitespace-nowrap">Not assigned</span>}</td>
      <td className={`${TD} whitespace-nowrap tabular-nums text-neutral-700`}>{item.jobTime ?? '—'}</td>
      <td className={TD}><DepartCell item={item} /></td>
      {/* Result and Traffic's controls share a cell so the table fits a 1024 screen. */}
      <td className={TD}>
        <div className="flex flex-wrap items-center gap-1.5">
          <EarlyJobStateChip item={item} amount={amount} />
          <EarlyJobClosedChip item={item} />
          <div className="ml-auto">
            <EarlyJobControls item={item} amount={amount} canDecide busy={rows.isBusy(item)} onAction={(action) => rows.act(item, action)} />
          </div>
        </div>
      </td>
      <td className={cn(TD, 'whitespace-nowrap pr-4 text-right tabular-nums', pays ? 'font-semibold text-ink' : 'text-neutral-400')}>
        {pays ? fmtSgd(amount) : '—'}
      </td>
    </tr>
  );
}

/** The board day's Early Jobs as a nested table (neutral header): who, Job time, Depart, result, amount, Traffic controls. */
export default function EarlyJobsTable({ items, amount, rows }: { items: EarlyJobItem[]; amount: number; rows: EarlyJobRows }) {
  return (
    <>
      <div className="overflow-x-auto">
        <table className="cc-table cc-table-nested w-full min-w-[44rem] border-collapse">
          <thead>
            <tr>
              <th className={`${TH} pl-4`}>Vehicle</th>
              <th className={TH}>CCR</th>
              <th className={TH}>Job time</th>
              <th className={TH}>Depart</th>
              <th className={TH}>Result</th>
              <th className={`${TH} pr-4 text-right`}>Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-warm-border)]">
            {items.map((item) => <EarlyJobTableRow key={item.jobId} item={item} amount={amount} rows={rows} />)}
          </tbody>
        </table>
      </div>
      <p className="border-t border-[var(--color-warm-border)] px-4 py-2 text-xs text-neutral-500">
        One early {fmtSgd(amount)} per CCR per day. Restoring or untagging a filed claim amends it; Finance approves it in Incentives as usual.
      </p>
    </>
  );
}
