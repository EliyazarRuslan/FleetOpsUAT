'use client';

import type { ColumnDatum, ColumnSeries } from './ColumnChart';
import { CHART, CHART_TEXT_MIN } from './chart-tokens';
import { CHAR_W, PAD_R, type ColumnLayout } from './columnChartLayout';
import { CspDiv, CspSpan } from '@/components/security/Csp';


interface PeakLabelProps {
  layout: ColumnLayout;
  valueFormat: (value: number) => string;
}

/**
 * Peak label — the only number drawn on the plot. Anchored away from
 * whichever edge it is near so a long money figure can't spill out.
 */
export function PeakLabel({ layout, valueFormat }: PeakLabelProps) {
  const { totals, peakIdx, padL, slotW, W, y } = layout;
  if (totals[peakIdx] <= 0) return null;
  const text = valueFormat(totals[peakIdx]);
  const halfW = (text.length * CHAR_W) / 2;
  const center = padL + peakIdx * slotW + slotW / 2;
  const overflowsRight = center + halfW > W - PAD_R;
  const overflowsLeft = center - halfW < padL;
  return (
    <text
      x={overflowsRight ? W - PAD_R : overflowsLeft ? padL : center}
      y={y(totals[peakIdx]) - 6}
      fontSize={CHART_TEXT_MIN}
      fontWeight={700}
      fill={CHART.charcoal}
      textAnchor={overflowsRight ? 'end' : overflowsLeft ? 'start' : 'middle'}
    >
      {text}
    </text>
  );
}

interface ColumnTooltipProps {
  layout: ColumnLayout;
  hoverIdx: number;
  datum: ColumnDatum | undefined;
  series: ColumnSeries[];
  stacked: boolean;
  valueFormat: (value: number) => string;
}

/** Tooltip — HTML overlay so the type matches the rest of the page. */
export function ColumnTooltip({ layout, hoverIdx, datum, series, stacked, valueFormat }: ColumnTooltipProps) {
  if (datum === undefined) return null;
  const { padL, slotW, W, shownLabels, totals } = layout;
  return (
    <CspDiv
      className="pointer-events-none absolute z-10 min-w-32 -translate-x-1/2 rounded-lg border border-[var(--color-warm-border)] bg-white px-3 py-2 shadow-lg"
      style={{ left: `${((padL + hoverIdx * slotW + slotW / 2) / W) * 100}%`, top: 0 }}
      aria-hidden
    >
      <p className="text-xs font-semibold text-charcoal">{shownLabels[hoverIdx]}</p>
      <ul className="mt-1 space-y-0.5">
        {series.map((s) => (
          <li key={s.key} className="flex items-center gap-2 text-xs whitespace-nowrap">
            <CspSpan aria-hidden className="size-2 shrink-0 rounded-sm" style={{ background: s.color }} />
            {series.length > 1 && <span className="text-neutral-500">{s.label}</span>}
            <span className="ml-auto font-semibold tabular-nums text-charcoal">{valueFormat(datum.values[s.key] ?? 0)}</span>
          </li>
        ))}
      </ul>
      {stacked && series.length > 1 && (
        <p className="mt-1 border-t border-[var(--color-warm-border)] pt-1 text-xs text-neutral-500">
          Total <span className="font-semibold tabular-nums text-charcoal">{valueFormat(totals[hoverIdx])}</span>
        </p>
      )}
    </CspDiv>
  );
}

/** Legend — present whenever identity can't come from the title alone. */
export function ColumnLegend({ series }: { series: ColumnSeries[] }) {
  return (
    // react-doctor-disable-next-line react-doctor/no-redundant-roles -- explicit role="list" restores semantics Safari/VoiceOver strips when list-style is removed (Tailwind preflight)
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1" role="list">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5 text-xs">
          <CspSpan aria-hidden className="inline-block size-2.5 rounded-sm" style={{ background: s.color }} />
          <span className="font-medium text-charcoal">{s.label}</span>
        </li>
      ))}
    </ul>
  );
}
