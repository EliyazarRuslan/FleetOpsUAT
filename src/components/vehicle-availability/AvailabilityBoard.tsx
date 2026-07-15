'use client';

import { useMemo } from 'react';
import { BoardCard, BoardColumn, BoardScroller } from '@/components/replacements/BoardLayout';
import { AVAILABILITY_STATUS_OPTIONS } from '@/lib/availabilityStatus';
import { daysOutClass, displayDate, normalizeStatusKey } from './helpers';
import type { AvailabilityRow } from './types';

const NO_STATUS = 'No Status';

/** Legend order index for a raw status; unknowns sort after known statuses. */
const STATUS_ORDER = new Map(
  AVAILABILITY_STATUS_OPTIONS.map((s, i) => [normalizeStatusKey(s), i] as const),
);

function orderIndex(status: string): number {
  return STATUS_ORDER.get(normalizeStatusKey(status)) ?? Number.MAX_SAFE_INTEGER;
}

function RowMeta({ r }: { r: AvailabilityRow }) {
  const date = displayDate(r.dateOut);
  const hasDays = Boolean(r.daysOut?.trim());
  if (!hasDays && date === '—') return null;
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      {hasDays && <span className={daysOutClass(r.daysOut)}>{r.daysOut}d out</span>}
      {date !== '—' && <span>· since {date}</span>}
    </span>
  );
}

/**
 * Board (kanban) presentation of an availability register, grouped by status.
 * Columns cover the statuses actually present in the fetched rows, ordered by
 * the workbook status legend (unknown statuses last, then alphabetical).
 * Read-only — a different view of the same data the table renders.
 */
export default function AvailabilityBoard({ rows }: { rows: AvailabilityRow[] }) {
  const columns = useMemo(() => {
    const map = new Map<string, AvailabilityRow[]>();
    for (const r of rows) {
      const key = r.status?.trim() || NO_STATUS;
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }
    const names = [...map.keys()].sort(
      (a, b) => orderIndex(a) - orderIndex(b) || a.localeCompare(b),
    );
    return names.map((name) => [name, map.get(name) ?? []] as [string, AvailabilityRow[]]);
  }, [rows]);

  return (
    <BoardScroller>
      {columns.map(([status, groupRows]) => (
        <BoardColumn key={status} label={status} count={groupRows.length}>
          {groupRows.map((r) => (
            <BoardCard
              key={r.id}
              plate={r.vehicleNo}
              makeModel={r.makeModel}
              colour={r.colour}
              tag={r.category}
              meta={<RowMeta r={r} />}
            />
          ))}
        </BoardColumn>
      ))}
    </BoardScroller>
  );
}
