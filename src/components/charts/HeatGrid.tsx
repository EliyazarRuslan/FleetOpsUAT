'use client';

import { useState } from 'react';
import { CHART, CHART_PRIMARY_RGB } from './chart-tokens';
import { CspDiv, CspSpan } from '@/components/security/Csp';
import ChartEmpty from './ChartEmpty';

export interface HeatGridProps {
  matrix: number[][];
  rowLabels?: string[];
  colLabels?: (i: number) => string;
  unit?: string;
}

const DEFAULT_ROW_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DEFAULT_COL_LABEL = (h: number) => (h % 3 === 0 ? String(h) : '');

// ── Heat grid — N rows × 24 cols alpha-ramp ───────────────────────────────
// Extracted verbatim from analytics/page.tsx, generalized: pluggable row
// labels, column-label formatter, and value unit. Defaults reproduce the
// original 7-day × 24-hour "jobs" heat grid exactly.
export default function HeatGrid({ matrix, rowLabels = DEFAULT_ROW_LABELS, colLabels = DEFAULT_COL_LABEL, unit = 'jobs' }: HeatGridProps) {
  const [hover, setHover] = useState<{ d: number; h: number } | null>(null);
  const days = rowLabels;
  const max = Math.max(...matrix.flat(), 1);
  const empty = !matrix.flat().some((v) => v > 0);

  const color = (v: number) => {
    if (v === 0) return 'var(--color-neutral-50)';
    const t = v / max;
    // ramp from primary-50 → primary-dark alpha
    const a = 0.15 + t * 0.85;
    return `rgba(${CHART_PRIMARY_RGB}, ${a.toFixed(3)})`;
  };

  // Locate peak cell for the figure's aria-label.
  let peakVal = 0;
  let peakD = 0;
  let peakH = 0;
  for (let d = 0; d < matrix.length; d++) {
    const row = matrix[d] ?? [];
    for (let h = 0; h < row.length; h++) {
      if (row[h] > peakVal) {
        peakVal = row[h];
        peakD = d;
        peakH = h;
      }
    }
  }
  const heatAriaLabel = peakVal > 0
    ? `Jobs by day and hour, peak ${peakVal} on ${days[peakD]} ${String(peakH).padStart(2, '0')}:00`
    : 'Jobs by day and hour';

  if (empty) return <ChartEmpty height={160} />;

  return (
    <figure role="img" aria-label={heatAriaLabel}>
      <div className="grid gap-[2px] csp-static-125ae7451cfc" >
        {/* Header hour row */}
        <div />
        {Array.from({ length: 24 }).map((_, h) => (
          <div key={`hh-${h}`} className="text-xs text-neutral-500 text-center tabular-nums h-4 flex items-end justify-center">
            {colLabels(h)}
          </div>
        ))}
        {/* Cells */}
        {days.map((d, di) => (
          <div key={`row-${di}`} className="contents">
            <div className="text-xs font-semibold text-neutral-500 pr-2 flex items-center">{d}</div>
            {Array.from({ length: 24 }).map((_, h) => {
              const v = matrix[di]?.[h] ?? 0;
              const isHover = hover?.d === di && hover?.h === h;
              return (
                <CspDiv key={`c-${di}-${h}`}
                  onMouseEnter={() => setHover({ d: di, h })} onMouseLeave={() => setHover(null)}
                  className="relative aspect-square rounded-[2px] cursor-default transition-transform hover:scale-[1.4] hover:z-10"
                  style={{ background: color(v), boxShadow: isHover ? `0 0 0 1px ${CHART.primary}` : undefined }}
                  title={`${d} ${h}:00 — ${v} ${unit}`}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-neutral-500">
        <span>
          {hover ? (
            <><span className="font-semibold text-charcoal">{days[hover.d]} {String(hover.h).padStart(2, '0')}:00</span> · {matrix[hover.d]?.[hover.h] ?? 0} {unit}</>
          ) : (
            <>Hover a cell to inspect</>
          )}
        </span>
        <span className="flex items-center gap-1">
          Less
          {[0.15, 0.35, 0.55, 0.75, 1].map((t) => (
            <CspSpan key={t} className="size-3 rounded-[2px]" style={{ background: `rgba(${CHART_PRIMARY_RGB}, ${t})` }} />
          ))}
          More
        </span>
      </div>
    </figure>
  );
}
