'use client';

import { useMemo } from 'react';
import { formatDate } from '@/lib/utils';
import { BoardCard, BoardColumn, BoardScroller } from './BoardLayout';
import { POOL_STATUS_OPTIONS } from './poolStatus';

/** Subset of the pool row the board renders (structurally satisfied by the
 *  page's ReplacementVehicle). */
export interface PoolBoardVehicle {
  id: string;
  vehicle: string;
  makeModel: string | null;
  colour: string | null;
  allocation: string | null;
  status: string;
  replacementFor: string | null;
  daysOut: number | null;
  dateOut: string | null;
}

const UNKNOWN_STATUS = 'Unknown';

function daysOutClass(days: number): string {
  if (days >= 7) return 'font-semibold text-[var(--status-danger-fg)]';
  if (days >= 3) return 'font-semibold text-[var(--status-warning-fg)]';
  return 'font-semibold text-neutral-600';
}

function PoolMeta({ v }: { v: PoolBoardVehicle }) {
  if (v.daysOut == null && !v.dateOut) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      {v.daysOut != null && <span className={daysOutClass(v.daysOut)}>{v.daysOut}d out</span>}
      {v.dateOut && <span>· since {formatDate(v.dateOut)}</span>}
    </span>
  );
}

/**
 * Board (kanban) presentation of the Replacement Pool, grouped by status.
 * Columns follow the canonical POOL_STATUS_OPTIONS order; any unmapped status
 * is appended. Empty columns still render as drop-less placeholders.
 */
export default function PoolBoard({ vehicles }: { vehicles: PoolBoardVehicle[] }) {
  const columns = useMemo(() => {
    const map = new Map<string, PoolBoardVehicle[]>();
    for (const status of POOL_STATUS_OPTIONS) map.set(status, []);
    for (const v of vehicles) {
      const key = v.status?.trim() || UNKNOWN_STATUS;
      const list = map.get(key);
      if (list) list.push(v);
      else map.set(key, [v]);
    }
    return [...map.entries()];
  }, [vehicles]);

  return (
    <BoardScroller>
      {columns.map(([status, rows]) => (
        <BoardColumn key={status} label={status} count={rows.length}>
          {rows.map((v) => (
            <BoardCard
              key={v.id}
              plate={v.vehicle}
              makeModel={v.makeModel}
              colour={v.colour}
              tag={v.allocation}
              covers={v.replacementFor}
              meta={<PoolMeta v={v} />}
            />
          ))}
        </BoardColumn>
      ))}
    </BoardScroller>
  );
}
