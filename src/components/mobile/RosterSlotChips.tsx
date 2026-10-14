'use client';

import { ROSTER_SLOTS, SLOT_SHORT, type RosterSlot } from '@/lib/breakdownRoster/types';
import type { SrtLeadDto } from '@/lib/mobile/types';

interface RosterSlotChipsProps {
  slots: SrtLeadDto['slots'] | undefined;
  mySlot: RosterSlot | null;
}

const SLOT_KEY: Readonly<Record<RosterSlot, keyof SrtLeadDto['slots']>> = {
  1: 'main',
  2: 'standby2',
  3: 'standby3',
};

/**
 * Today's Breakdown Roster strip under the Recoveries header — "No. 1 Yong ·
 * No. 2 Ken · No. 3 Farhan". The caller's own slot is highlighted in gold.
 * Renders nothing until the roster payload arrives; an empty roster day shows
 * a single muted chip so the crew knows nobody is rostered.
 */
export default function RosterSlotChips({ slots, mySlot }: RosterSlotChipsProps) {
  if (!slots) return null;
  const rostered = ROSTER_SLOTS.filter((slot) => slots[SLOT_KEY[slot]] != null);
  return (
    <ul
      aria-label="Today's breakdown roster"
      className="flex flex-wrap items-center gap-1.5 border-b border-[var(--color-warm-border)] bg-white px-4 py-2"
    >
      {rostered.length === 0 && (
        <li className="rounded-full border border-dashed border-[var(--color-warm-border)] px-2.5 py-1 text-mobile-label font-semibold text-neutral-500">
          No roster today
        </li>
      )}
      {rostered.map((slot) => (
        <SlotChip
          key={slot}
          slot={slot}
          name={slots[SLOT_KEY[slot]]?.name ?? ''}
          mine={mySlot === slot}
        />
      ))}
    </ul>
  );
}

function SlotChip({ slot, name, mine }: { slot: RosterSlot; name: string; mine: boolean }) {
  const shell = mine
    ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/15 text-charcoal'
    : 'border-[var(--color-warm-border)] bg-[var(--color-surface)] text-neutral-600';
  const tag = slot === 1 ? 'text-[var(--color-primary-dark)]' : 'text-neutral-400';
  return (
    <li
      aria-current={mine ? 'true' : undefined}
      className={`flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-mobile-label font-semibold ${shell}`}
    >
      {slot === 1 && <span aria-hidden>👑</span>}
      <span className={`font-mono uppercase tracking-label ${tag}`}>{SLOT_SHORT[slot]}</span>
      <span className="min-w-0 break-words">{name}</span>
      {mine && <span className="sr-only">(you)</span>}
    </li>
  );
}
