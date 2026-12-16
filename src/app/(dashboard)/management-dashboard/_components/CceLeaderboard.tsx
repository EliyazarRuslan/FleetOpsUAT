'use client';

import EmptyState from '@/components/ui/EmptyState';
import type { CceRow } from '@/lib/managementDashboard/types';
import { dec1, int } from '../_lib/format';
import Sparkline from './Sparkline';

const HEADS = ['#', 'CCE', 'Jobs', 'Today', 'Avg / active day', 'Dispatched', 'Last 30 days'];

/** Ranked CCE table — rank 1 carries the single gold accent on this tab. */
export default function CceLeaderboard({ rows }: { rows: CceRow[] }) {
  if (rows.length === 0) return <EmptyState compact bare title="No jobs raised in this window" />;

  return (
    <div className="max-h-[420px] overflow-auto">
      <table className="w-full min-w-[42rem] border-collapse" aria-label="CCE productivity leaderboard">
        <thead className="dash-sticky-head sticky top-0 z-10">
          <tr>
            {HEADS.map((head, index) => (
              <th key={head} scope="col" className={`label-th px-2 py-2 ${index <= 1 ? 'text-left' : 'text-right'} ${index === 6 ? 'pr-3' : ''}`}>{head}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.email ?? row.name} className={`border-t border-[var(--color-warm-border)] ${index === 0 ? 'dash-rank-1 border-l-4 border-l-[var(--color-primary)]' : ''}`}>
              <td className="py-2 pl-3 pr-2 text-left text-xs font-semibold tabular-nums text-neutral-500 in-[[data-kiosk]]:text-sidebar-muted!">{index + 1}</td>
              <th scope="row" className="max-w-[12rem] truncate px-2 py-2 text-left text-xs font-semibold text-ink" title={row.email ?? row.name}>{row.name}</th>
              <td className="px-2 py-2 text-right text-sm font-bold tabular-nums text-ink">{int(row.month)}</td>
              <td className="px-2 py-2 text-right text-xs tabular-nums">
                {row.today > 0
                  ? <span className="rounded-sm bg-[color-mix(in_srgb,var(--color-primary)_28%,transparent)] px-1.5 py-0.5 font-semibold text-ink">{int(row.today)}</span>
                  : <span className="text-neutral-300">—</span>}
              </td>
              <td className="px-2 py-2 text-right text-xs tabular-nums text-neutral-600">{dec1(row.avgPerActiveDay)}</td>
              <td className="px-2 py-2 text-right text-xs tabular-nums text-neutral-600">{int(row.dispatched)}</td>
              <td className="py-2 pl-2 pr-3 text-right"><Sparkline values={row.spark} label={`${row.name} jobs over the last 30 days`} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
