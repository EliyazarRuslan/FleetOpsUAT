'use client';

import { useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import { CHART, CHART_PRIMARY_RGB } from '@/components/charts';
import type { HeatMatrix } from '@/lib/managementDashboard/types';
import { CspDiv, CspSpan } from '@/components/security/Csp';


interface Props {
  data: HeatMatrix;
  /** What one cell counts, e.g. "jobs". */
  unit?: string;
  /** Names the figure for assistive tech. */
  label: string;
}

/** Loudest cell in the grid — drives the aria-label so the figure says something. */
function peakOf(data: HeatMatrix): { value: number; row: string; col: string } {
  let value = 0;
  let row = '';
  let col = '';
  for (let r = 0; r < data.matrix.length; r++) {
    const cells = data.matrix[r] ?? [];
    for (let c = 0; c < cells.length; c++) {
      if (cells[c] > value) {
        value = cells[c];
        row = data.rows[r] ?? '';
        col = data.cols[c] ?? '';
      }
    }
  }
  return { value, row, col };
}

/**
 * Alpha-ramp heat grid with a caller-supplied column set.
 *
 * The shared `charts/HeatGrid` is hard-wired to 24 hour columns; this band
 * needs five time slots on one tab and up to 31 bucket columns on another, so
 * the Management Dashboard carries its own variable-width copy.
 */
export default function DashHeatGrid({ data, unit = 'jobs', label }: Props) {
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const max = Math.max(...data.matrix.flat(), 1);
  const dense = data.cols.length > 14;
  // A packed grid can't fit "12 Aug" in a 14px column, so drop to the leading
  // token ("12") and thin the labels out to every third column.
  const colLabel = (col: string, index: number) => {
    if (!dense) return col;
    return index % 3 === 0 ? col.split(' ')[0] : '';
  };
  const peak = peakOf(data);
  if (peak.value === 0) return <EmptyState compact bare title={`No ${unit} in this window`} />;

  const background = (value: number) =>
    value === 0 ? 'var(--color-neutral-50)' : `rgba(${CHART_PRIMARY_RGB}, ${(0.15 + (value / max) * 0.85).toFixed(3)})`;

  const hovered = hover ? data.matrix[hover.r]?.[hover.c] ?? 0 : null;

  return (
    <figure role="img" aria-label={peak.value > 0 ? `${label}; peak ${peak.value} ${unit} on ${peak.row} ${peak.col}` : label}>
      <div className="overflow-x-auto">
        <CspDiv className="grid min-w-fit gap-[2px]" style={{ gridTemplateColumns: `${dense ? '8.5rem' : '3rem'} repeat(${data.cols.length}, minmax(14px, 1fr))` }}>
          <div />
          {data.cols.map((col, c) => (
            <div key={`h-${c}`} className="flex h-5 items-end justify-center truncate text-xs text-neutral-500" title={col}>
              {colLabel(col, c)}
            </div>
          ))}
          {data.rows.map((rowLabel, r) => (
            <div key={`r-${r}`} className="contents">
              <div className="flex items-center truncate pr-2 text-xs font-semibold text-neutral-500" title={rowLabel}>{rowLabel}</div>
              {data.cols.map((col, c) => {
                const value = data.matrix[r]?.[c] ?? 0;
                const isHover = hover?.r === r && hover?.c === c;
                return (
                  <CspDiv
                    key={`c-${r}-${c}`}
                    onMouseEnter={() => setHover({ r, c })}
                    onMouseLeave={() => setHover(null)}
                    className="relative h-6 cursor-default rounded-sm transition-transform hover:z-10 hover:scale-110"
                    style={{ background: background(value), boxShadow: isHover ? `0 0 0 1px ${CHART.primary}` : undefined }}
                    title={`${rowLabel} · ${col} — ${value} ${unit}`}
                  />
                );
              })}
            </div>
          ))}
        </CspDiv>
      </div>
      <figcaption className="mt-3 flex items-center justify-between gap-3 text-xs text-neutral-500">
        <span>
          {hover ? (
            <><span className="font-semibold text-charcoal">{data.rows[hover.r]} · {data.cols[hover.c]}</span> — {hovered} {unit}</>
          ) : 'Hover a cell to inspect'}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          Less
          {[0.15, 0.35, 0.55, 0.75, 1].map((t) => (
            <CspSpan key={t} className="size-3 rounded-sm" style={{ background: `rgba(${CHART_PRIMARY_RGB}, ${t})` }} />
          ))}
          More
        </span>
      </figcaption>
    </figure>
  );
}
