'use client';

import type { HeroAccent, HeroTile } from '../_lib/dashTypes';
import DashPanel from './DashPanel';

const ACCENT_BAR: Record<HeroAccent, string> = {
  gold: 'var(--color-primary)',
  green: 'var(--status-success-fg)',
  red: 'var(--status-danger-fg)',
  neutral: 'rgba(255,255,255,0.25)',
};

/** Signed reading — "+4.2 pp" / "−3 jobs" / "0". */
function readDelta(value: number, suffix: string): string {
  const rounded = Math.abs(value) < 10 ? value.toFixed(1) : String(Math.round(value));
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${rounded.replace('-', '')}${suffix}`;
}

/** Green when the movement is the good direction, red when it is not. */
function DeltaChip({ value, suffix = '', goodWhenUp = true }: { value: number; suffix?: string; goodWhenUp?: boolean }) {
  if (!Number.isFinite(value) || value === 0) {
    return <span className="rounded-sm bg-white/10 px-1.5 py-0.5 text-3xs font-semibold text-white/60 tabular-nums">no change</span>;
  }
  const good = value > 0 === goodWhenUp;
  const tone = good
    ? 'bg-[color-mix(in_srgb,var(--status-success-fg)_28%,transparent)] text-white'
    : 'bg-[color-mix(in_srgb,var(--status-danger-fg)_32%,transparent)] text-white';
  return <span className={`rounded-sm px-1.5 py-0.5 text-3xs font-semibold tabular-nums ${tone}`}>{readDelta(value, suffix)}</span>;
}

/**
 * The charcoal headline band — four figures white-on-charcoal with a coloured
 * accent rule, sitting above every tab's charts. Deliberately the only inverted
 * surface on the page so the eye lands here first.
 */
export default function HeroTiles({ tiles }: { tiles: HeroTile[] }) {
  return (
    <DashPanel tone="dark" className="industrial-pattern">
      <ul className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4" role="list">
        {tiles.map((tile) => (
          <li key={tile.label} className="border-l-2 pl-3" style={{ borderColor: ACCENT_BAR[tile.accent ?? 'neutral'] }}>
            <p className="text-3xs font-semibold uppercase tracking-[var(--tracking-label)] text-white/50">{tile.label}</p>
            <p className="mt-1 text-2xl font-bold leading-none tabular-nums">{tile.value}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {tile.sub && <span className="text-3xs text-white/50">{tile.sub}</span>}
              {tile.delta && <DeltaChip {...tile.delta} />}
            </div>
          </li>
        ))}
      </ul>
    </DashPanel>
  );
}
