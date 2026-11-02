'use client';
import { CspSpan } from '@/components/security/Csp';


// Podium metals, then a quiet neutral chip. Deliberately not emoji medals — the
// wallboard renders at 1920 and emoji break the tabular rhythm.
const METALS: Record<number, { background: string; color: string }> = {
  1: { background: 'var(--color-primary)', color: 'var(--color-charcoal)' },
  2: { background: 'var(--color-rank-silver)', color: 'var(--color-charcoal)' },
  3: { background: 'var(--color-rank-bronze)', color: 'var(--color-white)' },
};

/** Filled rank circle — gold / silver / bronze for the podium, neutral after. */
export default function RankChip({ rank }: { rank: number }) {
  const metal = METALS[rank];
  return (
    <CspSpan
      className={`inline-flex size-6 items-center justify-center rounded-full text-3xs font-bold tabular-nums ${metal ? '' : 'bg-neutral-100 text-neutral-500'}`}
      style={metal}
      aria-label={`Rank ${rank}`}
    >
      {rank}
    </CspSpan>
  );
}
