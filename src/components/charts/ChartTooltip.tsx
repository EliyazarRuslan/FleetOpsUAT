'use client';

import { tooltipRows, type ChartSeries } from './theme';
import { CspSpan } from '@/components/security/Csp';

interface TipEntry {
  dataKey?: string | number | ((row: unknown) => unknown);
  value?: unknown;
  payload?: Record<string, unknown>;
}

export interface ChartTooltipProps {
  /** Every series the chart draws — the tooltip lists all of them, even when a value is missing. */
  series: readonly ChartSeries[];
  /** Stacked charts list the top segment first, matching the legend. */
  stacked?: boolean;
  /** Formats one value; defaults to the raw number. */
  format?: (value: number) => string;
  /** Formats the category/date heading. */
  labelFormat?: (label: string) => string;
  /** Show the sum line. Turn off when the series don't add up (rates, mixed units). */
  showTotal?: boolean;
  /** Extra read-only lines under the series, e.g. the counts behind a rate. */
  details?: (row: Readonly<Record<string, unknown>>) => ReadonlyArray<{ label: string; value: string }>;
  /** Injected by recharts. */
  active?: boolean;
  payload?: readonly TipEntry[];
  label?: string | number;
}

function rowOf(payload: readonly TipEntry[] | undefined): Record<string, number | null | undefined> {
  const entry = payload?.[0];
  if (!entry) return {};
  // Prefer the whole data row so a series recharts left out (null/0) still shows.
  const fromRow = entry.payload ?? {};
  const fromEntries = Object.fromEntries((payload ?? []).map((e) => [String(e.dataKey), e.value]));
  return { ...fromEntries, ...fromRow } as Record<string, number | null | undefined>;
}

/**
 * The one chart tooltip: heading, one row per series (missing values as "—")
 * in legend order, and the total. Pass as `<Tooltip content={<ChartTooltip series={…} />} />`
 * for recharts, or render directly from a hand-rolled SVG chart.
 */
export default function ChartTooltip({
  series,
  stacked = false,
  format = String,
  labelFormat,
  showTotal = true,
  details,
  active,
  payload,
  label,
}: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  const { rows, total } = tooltipRows(series, rowOf(payload), stacked);
  const heading = label == null ? '' : labelFormat ? labelFormat(String(label)) : String(label);
  return (
    <div className="card min-w-36 px-3 py-2 text-xs shadow-md">
      {heading && <p className="mb-1 font-semibold text-charcoal">{heading}</p>}
      <ul className="space-y-0.5">
        {rows.map((row) => (
          <li key={row.key} className="flex items-center justify-between gap-4 whitespace-nowrap">
            <span className="flex items-center gap-1.5 text-neutral-600">
              <CspSpan aria-hidden className="size-2 shrink-0 rounded-sm" style={{ background: row.color }} />
              {row.label}
            </span>
            <span className="font-semibold tabular-nums text-charcoal">{row.value === null ? '—' : format(row.value)}</span>
          </li>
        ))}
      </ul>
      {showTotal && series.length > 1 && total !== null && (
        <p className="mt-1 flex justify-between gap-4 border-t border-[var(--color-warm-border)] pt-1 text-neutral-600">
          <span>Total</span>
          <span className="font-semibold tabular-nums text-charcoal">{format(total)}</span>
        </p>
      )}
      {details && <TooltipDetails lines={details(payload[0]?.payload ?? {})} />}
    </div>
  );
}

/** The `details` lines: quieter than the series, below a hairline. */
function TooltipDetails({ lines }: { lines: ReadonlyArray<{ label: string; value: string }> }) {
  if (lines.length === 0) return null;
  return (
    <ul className="mt-1 space-y-0.5 border-t border-[var(--color-warm-border)] pt-1 text-neutral-600">
      {lines.map((line) => (
        <li key={line.label} className="flex justify-between gap-4 whitespace-nowrap">
          <span>{line.label}</span>
          <span className="tabular-nums text-charcoal">{line.value}</span>
        </li>
      ))}
    </ul>
  );
}
