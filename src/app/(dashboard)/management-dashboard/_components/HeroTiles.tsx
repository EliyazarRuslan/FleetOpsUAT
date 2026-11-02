'use client';

import type { HeroAccent, HeroTile } from '../_lib/dashTypes';
import DashPanel from './DashPanel';
import { CspLi } from '@/components/security/Csp';


const ACCENT_BAR: Record<HeroAccent, string> = {
  gold: 'var(--color-primary)',
  green: 'var(--status-success-fg)',
  red: 'var(--status-danger-fg)',
  neutral: 'var(--color-warm-border)',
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
    return <span className="rounded-sm bg-[var(--color-muted-bg)] px-1.5 py-0.5 text-3xs font-semibold text-neutral-500 tabular-nums">no change</span>;
  }
  const good = value > 0 === goodWhenUp;
  const tone = good
    ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
    : 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]';
  return <span className={`rounded-sm px-1.5 py-0.5 text-3xs font-semibold tabular-nums ${tone}`}>{readDelta(value, suffix)}</span>;
}

/**
 * The light editorial summary — charcoal figures with a restrained
 * accent rule, sitting above every tab's charts. Deliberately the leading
 * summary surface on the page.
 */
export default function HeroTiles({ tiles }: { tiles: HeroTile[] }) {
  return (
    <DashPanel tone="light" className="signature-management-band">
      <ul className="grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4" role="list">
        {tiles.map((tile) => (
          <CspLi key={tile.label} className="border-l-2 pl-3" style={{ borderColor: ACCENT_BAR[tile.accent ?? 'neutral'] }}>
            <p className="signature-label text-3xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">{tile.label}</p>
            <p className="signature-value mt-1 text-2xl font-bold leading-none tabular-nums">{tile.value}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {tile.sub && <span className="text-3xs text-neutral-500">{tile.sub}</span>}
              {tile.delta && <DeltaChip {...tile.delta} />}
            </div>
          </CspLi>
        ))}
      </ul>
    </DashPanel>
  );
}
