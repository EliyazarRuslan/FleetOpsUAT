'use client';

import { useState } from 'react';
import { CHART, CHART_TEXT_MIN, statusColor } from './chart-tokens';
import { CspSpan } from '@/components/security/Csp';


export interface DonutProps {
  items: { label: string; count: number }[];
  colorFn?: (label: string) => string;
  centerLabel?: string;
  /** Formats the legend and centre figures. Defaults to the raw count. */
  valueFormat?: (value: number) => string;
  /** Names the ring for assistive tech. */
  label?: string;
}

// ── Donut — proportional ring with hover-isolated legend ──────────────────
// Extracted verbatim from analytics/page.tsx, generalized: pluggable color
// function (defaults to shared statusColor) and configurable center caption.
export default function Donut({
  items,
  colorFn = statusColor,
  centerLabel = 'TOTAL',
  valueFormat,
  label = 'Jobs by status',
}: DonutProps) {
  const [hover, setHover] = useState<number | null>(null);
  const total = items.reduce((s, i) => s + i.count, 0);
  const readValue = (value: number) => (valueFormat ? valueFormat(value) : String(value));
  if (total === 0) return <div className="flex h-[180px] items-center justify-center text-xs text-neutral-400">No data</div>;

  const R = 70, r = 42, CX = 90, CY = 90;
  const start = -Math.PI / 2;
  // Build cumulative angle offsets so each arc can compute its sweep without
  // mutating a closure variable inside the map callback (rules-of-react purity).
  // Single pass: push the running total instead of spreading the accumulator.
  const offsets: number[] = [];
  let sweep = 0;
  for (const it of items) {
    sweep += (it.count / total) * Math.PI * 2;
    offsets.push(sweep);
  }
  const arcs = items.map((it, idx) => {
    const a0 = start + (idx === 0 ? 0 : offsets[idx - 1]);
    const a1 = start + offsets[idx];
    const frac = it.count / total;
    const large = frac > 0.5 ? 1 : 0;
    const x0 = CX + R * Math.cos(a0), y0 = CY + R * Math.sin(a0);
    const x1 = CX + R * Math.cos(a1), y1 = CY + R * Math.sin(a1);
    const xr0 = CX + r * Math.cos(a0), yr0 = CY + r * Math.sin(a0);
    const xr1 = CX + r * Math.cos(a1), yr1 = CY + r * Math.sin(a1);
    const d = `M${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1} L${xr1},${yr1} A${r},${r} 0 ${large} 0 ${xr0},${yr0} Z`;
    return { d, color: colorFn(it.label), label: it.label, count: it.count, pct: Math.round(frac * 100), idx };
  });

  return (
    <div className="flex gap-5 items-center">
      <svg viewBox="0 0 180 180" width={180} height={180} role="img" aria-label={`${label}, total ${readValue(total)}`}>
        {arcs.map((a, i) => (
          <path key={a.label} d={a.d} fill={a.color} opacity={hover === null || hover === i ? 1 : 0.35}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            className="csp-static-6a196ce9b300" />
        ))}
        {/* Center label */}
        <text x={CX} y={CY - 4} fontSize={22} fontWeight={700} textAnchor="middle" fill={CHART.charcoal}>
          {hover === null ? readValue(total) : readValue(arcs[hover].count)}
        </text>
        <text x={CX} y={CY + 14} fontSize={CHART_TEXT_MIN} fontWeight={600} textAnchor="middle" fill={CHART.text} letterSpacing={1.4}>
          {hover === null ? centerLabel : `${arcs[hover].pct}%`}
        </text>
      </svg>
      <ul className="flex-1 space-y-1.5 text-xs">
        {arcs.map((a, i) => (
          <li key={a.label}
            onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            className={`flex items-center justify-between gap-2 rounded px-2 py-1 cursor-default transition-colors ${hover === i ? 'bg-neutral-100' : ''}`}>
            <span className="flex items-center gap-2 min-w-0">
              <CspSpan className="size-2.5 rounded-full shrink-0" style={{ background: a.color }} />
              <span className="truncate font-medium text-charcoal">{a.label.replace(/_/g, ' ')}</span>
            </span>
            <span className="shrink-0 text-neutral-500 tabular-nums">{readValue(a.count)} <span className="text-neutral-300">· {a.pct}%</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}
