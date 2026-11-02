'use client';

import {
  DAY_TYPE_LABEL,
  SLOT_LABEL,
  SLOT_SHORT,
  type DayType,
  type RosterSlot,
} from '@/lib/breakdownRoster/types';
import { fmtMoney } from './ledger.helpers';

/** Solid crown — the Breakdown Roster's No. 1 mark (same glyph as the Command Center pill). */
export function CrownIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path d="M5 16L3 6l5.5 4L12 4l3.5 6L21 6l-2 10H5zm0 2h14v2H5v-2z" />
    </svg>
  );
}

const SHELL: Readonly<Record<RosterSlot, string>> = {
  1: 'border-[var(--color-primary)]/60 bg-[var(--color-primary)]/15 text-[var(--color-primary-accessible)]',
  2: 'border-[var(--color-warm-border)] bg-surface-raised text-neutral-600',
  3: 'border-[var(--color-warm-border)] bg-surface-raised text-neutral-500',
};

/**
 * "No. 1" / "No. 2" / "No. 3" roster chip on a day row of the time record —
 * the crown marks the Main SRT. Hover shows slot, day type and duty rate.
 */
export default function RosterSlotChip({
  slot,
  dayType,
  amount,
}: {
  slot: RosterSlot;
  dayType: DayType | null;
  amount: number;
}) {
  const detail = [SLOT_LABEL[slot], dayType ? DAY_TYPE_LABEL[dayType] : null, amount > 0 ? `$${fmtMoney(amount)} duty` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <span
      title={`Breakdown Roster — ${detail}`}
      aria-label={`Rostered ${SLOT_LABEL[slot]}`}
      className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-px font-mono text-3xs font-bold uppercase tracking-label ${SHELL[slot]}`}
    >
      {slot === 1 && <CrownIcon className="size-2.5 text-[var(--color-primary-dark)]" />}
      {SLOT_SHORT[slot]}
    </span>
  );
}
