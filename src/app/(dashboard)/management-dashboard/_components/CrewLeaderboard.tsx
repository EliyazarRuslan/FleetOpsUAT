'use client';

import { useState } from 'react';
import { CAT_PALETTE } from '@/components/charts';
import type { CrewRow } from '@/lib/managementDashboard/types';
import { dec1, int } from '../_lib/format';
import PctBar from './PctBar';
import RankChip from './RankChip';
import SegmentedControl from './SegmentedControl';
import { CspSpan } from '@/components/security/Csp';


type SortKey = 'completed' | 'completionPct';

const SORTS: readonly { key: SortKey; label: string }[] = [
  { key: 'completed', label: 'Completed' },
  { key: 'completionPct', label: 'Completion %' },
];

const HEADS = ['#', 'Crew', 'Assigned', 'Completed', 'Completion', 'D / R', 'Avg / day', 'OT hrs', 'Failed'];

/** Detailing versus Recovery mix for one crew member. */
function SplitBar({ detailing, recovery }: { detailing: number; recovery: number }) {
  const total = detailing + recovery;
  if (total === 0) return <span className="text-3xs text-neutral-300">—</span>;
  return (
    <span className="flex items-center justify-end gap-2" title={`${detailing} detailing · ${recovery} recovery`}>
      <span className="flex h-1.5 w-16 overflow-hidden rounded-sm" aria-hidden>
        <CspSpan style={{ width: `${(detailing / total) * 100}%`, background: CAT_PALETTE[1] }} />
        <CspSpan style={{ width: `${(recovery / total) * 100}%`, background: CAT_PALETTE[0] }} />
      </span>
      <span className="w-14 text-right text-3xs tabular-nums text-neutral-500">{int(detailing)} / {int(recovery)}</span>
    </span>
  );
}

/** Ranked crew table with a sort toggle on the two figures that matter. */
export default function CrewLeaderboard({ rows }: { rows: CrewRow[] }) {
  const [sort, setSort] = useState<SortKey>('completed');

  if (rows.length === 0) return <p className="py-10 text-center text-xs text-neutral-400">No crew activity in this window</p>;

  const sorted = [...rows].sort((a, b) => b[sort] - a[sort] || b.completed - a.completed);

  return (
    <div className="space-y-3">
      <SegmentedControl<SortKey> options={SORTS} value={sort} onChange={setSort} ariaLabel="Sort crew leaderboard" />
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full min-w-[52rem] border-collapse" aria-label="Crew performance leaderboard">
          <thead className="dash-sticky-head sticky top-0 z-10">
            <tr>
              {HEADS.map((head, index) => (
                <th key={head} scope="col" className={`label-th px-2 py-2 ${index <= 1 ? 'text-left' : 'text-right'}`}>{head}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr key={row.mobileUserId} className={`border-t border-[var(--color-warm-border)] ${row.rank === 1 ? 'dash-rank-1 border-l-4 border-l-[var(--color-primary)]' : ''}`}>
                <td className="py-2 pl-3 pr-2"><RankChip rank={row.rank} /></td>
                <th scope="row" className="max-w-[12rem] truncate px-2 py-2 text-left text-xs font-semibold text-charcoal" title={row.name}>{row.name}</th>
                <td className="px-2 py-2 text-right text-xs tabular-nums text-neutral-600">{int(row.assigned)}</td>
                <td className="px-2 py-2 text-right text-sm font-bold tabular-nums text-charcoal">{int(row.completed)}</td>
                <td className="px-2 py-2 text-right text-xs"><PctBar value={row.completionPct} /></td>
                <td className="px-2 py-2 text-right text-xs"><SplitBar detailing={row.detailing} recovery={row.recovery} /></td>
                <td className="px-2 py-2 text-right text-xs tabular-nums text-neutral-600">{dec1(row.avgPerWorkedDay)}</td>
                <td className="px-2 py-2 text-right text-xs tabular-nums text-neutral-600">{dec1(row.otHours)}</td>
                <td className="px-2 py-2 text-right text-xs tabular-nums">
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
