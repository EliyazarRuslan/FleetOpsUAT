import { legendOrder, type ChartSeries } from './theme';
import { CspSpan } from '@/components/security/Csp';

export interface ChartLegendProps {
  series: readonly ChartSeries[];
  /** Stacked charts list the top segment first so the key reads like the stack. */
  stacked?: boolean;
  /** Optional per-series figure shown after the label (e.g. the hovered value). */
  values?: Readonly<Record<string, string>>;
  className?: string;
}

/**
 * The one chart legend: readable 12px labels with a swatch, wrapping under the
 * plot, in the same order as the stack and the tooltip. Render it after the
 * chart instead of recharts' built-in `<Legend>`.
 */
export default function ChartLegend({ series, stacked = false, values, className = 'mt-3' }: ChartLegendProps) {
  return (
    // react-doctor-disable-next-line react-doctor/no-redundant-roles -- explicit role="list" restores semantics Safari/VoiceOver strips when list-style is removed (Tailwind preflight)
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 ${className}`} role="list">
      {legendOrder(series, stacked).map((s) => (
        <li key={s.key} className="flex items-center gap-1.5 text-xs">
          <CspSpan aria-hidden className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: s.color }} />
          <span className="font-medium text-current">{s.label}</span>
          {values?.[s.key] !== undefined && <span className="tabular-nums opacity-80">{values[s.key]}</span>}
        </li>
      ))}
    </ul>
  );
}
