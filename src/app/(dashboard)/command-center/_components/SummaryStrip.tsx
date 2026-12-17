'use client';

import { useId } from 'react';
import { cn } from '@/lib/utils';
import { slotBooked } from '../_lib/boardCounts';
import { slotRangeLabel } from '../_lib/slotLabel';
import { slotTileFoot } from '../_lib/plannerDisplay';
import { rentalLaneBuckets } from '@/lib/rentalState';

interface SummaryStripProps {
  summary: { total: number; picCount: number; completed: number };
  detail: { slots: Record<string, unknown[]>; slotBooked?: Record<string, number> } | undefined;
  /** Timed lanes with Traffic's live capacities — same list the table uses. */
  timedSlots: { key: string; label: string; maxSlots?: number }[];
  waitlistCount: number;
  breakdownCount: number;
  readyReturnCount: number;
  /** The tile currently filtering the board (`?kpi=`); null = none. */
  selected?: string | null;
  /** A tile was clicked — the page toggles its filter (see ../_lib/kpiFocus). */
  onTileClick?: (key: string) => void;
}

type FootTone = 'neutral' | 'warning' | 'danger';

interface Tile {
  key: string;
  label: string;
  value: string | number;
  /** Only text the board can compute; absent = no footer line. */
  foot?: { text: string; tone: FootTone };
}

/** One tile per timed lane: booked/capacity, the number every capacity
 *  readout on the planner shows (shared rule: ../_lib/boardCounts). */
function slotTiles(detail: SummaryStripProps['detail'], timedSlots: SummaryStripProps['timedSlots']): Tile[] {
  if (!detail) return [];
  return timedSlots.map((sm) => {
    const booked = slotBooked(detail.slotBooked, sm.key, (detail.slots[sm.key] ?? []).length);
    return {
      key: sm.key,
      label: slotRangeLabel(sm.label),
      value: sm.maxSlots ? `${booked}/${sm.maxSlots}` : booked,
      foot: slotTileFoot(booked, sm.maxSlots) ?? undefined,
    };
  });
}

function SummaryTile({ tile, pressed, onClick }: { tile: Tile; pressed: boolean; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={pressed} className={cn('dashboard-touch cc-tile', pressed && 'flat-selected')}>
      <span className="cc-tile-label">{tile.label}</span>
      <span className="cc-tile-value">{tile.value}</span>
      {tile.foot && <span className="cc-tile-foot" data-tone={tile.foot.tone}>{tile.foot.text}</span>}
    </button>
  );
}

function TotalTile({ summary, pressed, onClick }: { summary: SummaryStripProps['summary']; pressed: boolean; onClick: () => void }) {
  const scopeId = useId();
  const percent = summary.total > 0
    ? Math.min(100, Math.max(0, Math.round((summary.completed / summary.total) * 100)))
    : 0;
  return (
    <button type="button" onClick={onClick} aria-pressed={pressed} className={cn('dashboard-touch cc-tile cc-tile-total', pressed && 'flat-selected')} aria-label={`Total Jobs: ${summary.total}`} aria-describedby={scopeId}>
      <span className="cc-tile-label">Total jobs</span>
      <span className="flex flex-wrap items-baseline gap-x-3">
        <span className="cc-tile-value">{summary.total}</span>
        <span className="cc-caption tabular-nums">
          {summary.completed} completed · {summary.picCount} {summary.picCount === 1 ? 'CCE' : 'CCEs'}
        </span>
      </span>
      <progress className="cc-progress" aria-label="Job completion" title={`${summary.completed} of ${summary.total} jobs · ${percent}%`} max={100} value={percent} />
      <span id={scopeId} className="sr-only">Excl. cancelled</span>
    </button>
  );
}

/** The day's KPIs in one row of tiles; each tile filters the table view to
 *  its section (pressed while selected); "Total jobs" clears the filter. */
export default function SummaryStrip({ summary, detail, timedSlots, waitlistCount, breakdownCount, readyReturnCount, selected = null, onTileClick }: SummaryStripProps) {
  // Open Rental lane only (legacy RETURNS rows without a plate count too).
  const openRentalCount = rentalLaneBuckets(
    (detail?.slots ?? {}) as Record<string, { replacementVehicle?: string | null }[]>,
  ).OPEN_RENTAL.length;
  const tiles: Tile[] = [
    ...slotTiles(detail, timedSlots),
    { key: 'ready-return', label: 'Ready to return', value: readyReturnCount },
    { key: 'waitlist', label: 'Wait list', value: waitlistCount },
    { key: 'open-rental', label: 'Open rental', value: openRentalCount },
    { key: 'breakdown', label: 'Open breakdowns', value: breakdownCount, foot: { text: 'All dates', tone: 'danger' } },
  ];
  return (
    <section aria-label="Daily job summary" className="cc-tiles-wrap">
      <div className="cc-tiles">
        <TotalTile summary={summary} pressed={selected === null} onClick={() => onTileClick?.('total')} />
        {tiles.map((tile) => (
          <SummaryTile
            key={tile.key}
            tile={tile}
            pressed={selected === tile.key}
            onClick={onTileClick ? () => onTileClick(tile.key) : undefined}
          />
        ))}
      </div>
    </section>
  );
}
