'use client';
import { CspDiv } from '@/components/security/Csp';

/** Default bar: ink at 80% so it reads on light and dark cards. */
const CHART_BAR_DEFAULT = 'color-mix(in srgb, var(--color-ink) 80%, transparent)';

export interface LeaderboardRow {
  name: string;
  value: number;
  sub?: string;
  tone?: string;
}

export interface LeaderboardProps {
  rows: LeaderboardRow[];
  valueLabel?: string;
  /** Formats the inline figure. Defaults to the raw number. */
  valueFormat?: (value: number) => string;
}

// ── Leaderboard — ranked horizontal bars with proportional fill ───────────
// New chart generalizing FleetDashboard's CceWorkload. Rows are rendered in the
// order supplied (caller controls ranking); the widest row anchors the scale.
// Optional `sub` renders as a trailing caption and `tone` (any CSS color) tints
// the fill, defaulting to the charcoal brand bar.
export default function Leaderboard({ rows, valueLabel, valueFormat }: LeaderboardProps) {
  if (rows.length === 0) {
    return <div className="px-4 py-8 text-center text-xs text-neutral-400">No data</div>;
  }
  const maxValue = Math.max(1, ...rows.map((r) => Number(r.value)));
  const listLabel = valueLabel ? `Ranked by ${valueLabel}` : 'Leaderboard';

  return (
    <ul className="space-y-2.5" role="list" aria-label={listLabel}>
      {rows.map((r) => {
        const value = Number(r.value);
        return (
          <li key={r.name} className="flex items-center gap-3">
            <span className="w-28 shrink-0 truncate text-xs font-semibold text-ink" title={r.name}>{r.name}</span>
            <div className="relative h-5 flex-1 overflow-hidden rounded-md bg-neutral-100">
              <CspDiv className="h-full rounded-md" style={{ width: `${(value / maxValue) * 100}%`, background: r.tone ?? CHART_BAR_DEFAULT }} />
              <span className="absolute inset-y-0 left-2 flex items-center text-3xs font-bold text-white mix-blend-difference tabular-nums">{valueFormat ? valueFormat(value) : value}</span>
            </div>
            {r.sub && (
              <span className="w-24 shrink-0 truncate text-right text-3xs font-medium text-neutral-500" title={r.sub}>{r.sub}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
