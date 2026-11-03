'use client';

import { useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import { CAT_PALETTE } from '@/components/charts';
import type { CrewRow } from '@/lib/managementDashboard/types';
import { rankCrew, type CrewSortKey as SortKey } from '../_lib/crewRank';
import { dec1, int } from '../_lib/format';
import PctBar from './PctBar';
import RankChip from './RankChip';
import SegmentedControl from './SegmentedControl';
import { CspSpan } from '@/components/security/Csp';


const SORTS: readonly { key: SortKey; label: string }[] = [
  { key: 'completed', label: 'Completed' },
  { key: 'completionPct', label: 'Crew completion %' },
];

// Below xl (1024px viewport) Assigned, OT hrs and Failed stack under Completed,
// Avg / day and Completion, so the leaderboard fits its card.
const XL_COL = 'hidden xl:table-cell';
const HEADS: readonly { label: string; className?: string }[] = [
  { label: '#' },
  { label: 'Crew' },
  { label: 'Assigned', className: XL_COL },
  { label: 'Completed' },
  { label: 'Crew completion' },
  { label: 'Detailing / recovery' },
  { label: 'Avg / day' },
  { label: 'OT hrs', className: XL_COL },
  { label: 'Failed', className: XL_COL },
];
const STACKED_BASE = 'mt-0.5 block whitespace-nowrap text-xs font-normal tabular-nums xl:hidden';
const STACKED = `${STACKED_BASE} text-neutral-500`;

/** Detailing versus Recovery mix for one crew member. */
function SplitBar({ detailing, recovery }: { detailing: number; recovery: number }) {
  const total = detailing + recovery;
  if (total === 0) return <span className="text-xs text-neutral-300">—</span>;
  return (
    <span className="flex items-center justify-end gap-2" title={`${detailing} detailing · ${recovery} recovery`}>
      <span className="flex h-1.5 w-16 overflow-hidden rounded-sm" aria-hidden>
        <CspSpan style={{ width: `${(detailing / total) * 100}%`, background: CAT_PALETTE[1] }} />
        <CspSpan style={{ width: `${(recovery / total) * 100}%`, background: CAT_PALETTE[0] }} />
      </span>
      <span className="w-14 text-right text-xs tabular-nums text-neutral-500">{int(detailing)} / {int(recovery)}</span>
    </span>
  );
}

/** Ranked crew table with a sort toggle on the two figures that matter. */
export default function CrewLeaderboard({ rows }: { rows: CrewRow[] }) {
  const [sort, setSort] = useState<SortKey>('completed');

  if (rows.length === 0) return <EmptyState compact bare title="No crew activity in this window" />;

  // Ranks follow the sort the viewer picked, not the server's default order.
  const sorted = rankCrew(rows, sort);

  return (
    <div className="space-y-3">
      <SegmentedControl<SortKey> options={SORTS} value={sort} onChange={setSort} ariaLabel="Sort crew leaderboard" />
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full border-collapse xl:min-w-[56rem]" aria-label="Crew performance leaderboard">
          <thead className="dash-sticky-head sticky top-0 z-10">
            <tr>
              {HEADS.map((head, index) => (
                <th key={head.label} scope="col" className={`label-th px-2 py-2 ${index <= 1 ? 'text-left' : 'text-right'} ${head.className ?? ''}`}>{head.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr key={row.mobileUserId} className={`border-t border-[var(--color-warm-border)] ${row.rank === 1 ? 'dash-rank-1 border-l-4 border-l-[var(--color-primary)]' : ''}`}>
                <td className="py-2 pl-3 pr-2"><RankChip rank={row.rank} /></td>
                <th scope="row" className="px-2 py-2 text-left text-xs font-semibold text-charcoal">
                  <span className="block max-w-[8rem] truncate xl:max-w-[12rem]" title={row.name}>{row.name}</span>
                </th>
                <td className={`${XL_COL} px-2 py-2 text-right text-xs tabular-nums text-neutral-600`}>{int(row.assigned)}</td>
                <td className="px-2 py-2 text-right text-sm font-bold tabular-nums text-charcoal">
                  {int(row.completed)}
                  <span className={STACKED}>of {int(row.assigned)}</span>
                </td>
                <td className="px-2 py-2 text-right text-xs">
                  <PctBar value={row.completionPct} />
                  {row.failed > 0 && <span className={`${STACKED_BASE} text-[var(--status-danger-fg)]`}>{int(row.failed)} failed</span>}
                </td>
                <td className="px-2 py-2 text-right text-xs"><SplitBar detailing={row.detailing} recovery={row.recovery} /></td>
                <td className="px-2 py-2 text-right text-xs tabular-nums text-neutral-600">
                  {dec1(row.avgPerWorkedDay)}
                  <span className={STACKED}>{dec1(row.otHours)} OT hrs</span>
                </td>
                <td className={`${XL_COL} px-2 py-2 text-right text-xs tabular-nums text-neutral-600`}>{dec1(row.otHours)}</td>
                <td className={`${XL_COL} px-2 py-2 text-right text-xs tabular-nums`}>
                  {row.failed > 0
                    ? <span className="font-semibold text-[var(--status-danger-fg)]">{int(row.failed)}</span>
                    : <span className="text-neutral-300">0</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
