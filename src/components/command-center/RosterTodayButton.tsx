'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Spinner from '@/components/ui/spinner';
import { addDaysIso, fmtIsoDate } from '@/lib/sgTime';
import {
  ROSTER_SLOTS,
  SLOT_LABEL,
  SLOT_SHORT,
  type RosterCrewMember,
  type RosterSlot,
  type RosterSlotsToday,
} from '@/lib/breakdownRoster/types';

const ROSTER_HREF = '/breakdown-roster?tab=roster';

const SLOT_KEY: Readonly<Record<RosterSlot, 'main' | 'standby2' | 'standby3'>> = {
  1: 'main',
  2: 'standby2',
  3: 'standby3',
};

async function fetchRosterToday(): Promise<RosterSlotsToday> {
  const res = await fetch('/api/breakdown-roster/today');
  if (!res.ok) {
    const failed = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(failed?.error ?? "Failed to load today's roster");
  }
  const json = (await res.json()) as { success?: boolean; data?: RosterSlotsToday; error?: string };
  if (!json.success || !json.data) throw new Error(json.error ?? "Failed to load today's roster");
  return json.data;
}

/**
 * "No. 1 SRT" pill on the Breakdown Jobs panel header, read from today's
 * Breakdown Roster. Click opens a small dialog with today's No. 1 / 2 / 3, the
 * duty week and a link into the roster module. Nomination lives in the module;
 * this control is read-only.
 */
export default function RosterTodayButton() {
  const [open, setOpen] = useState(false);
  const { data, isError } = useQuery<RosterSlotsToday, Error>({
    queryKey: ['breakdown-roster', 'today'],
    queryFn: fetchRosterToday,
    staleTime: 60_000,
  });

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Today's breakdown roster"
        className="interactive flex shrink-0 items-center gap-1.5 rounded-lg border border-warm-border px-2.5 py-1 text-2xs font-semibold text-[var(--color-band-fg)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-accessible)] transition-colors"
      >
        <CrownIcon className="size-3.5 text-[var(--color-primary-accessible)]" />
        <PillLabel data={data} isError={isError} />
      </button>
      {open && <RosterTodayDialog data={data} isError={isError} onClose={() => setOpen(false)} />}
    </>
  );
}

function PillLabel({ data, isError }: { data: RosterSlotsToday | undefined; isError: boolean }) {
  if (isError) return <span className="text-[var(--status-warning-fg)]">Roster unavailable</span>;
  if (!data) return <span>No. 1 SRT: …</span>;
  if (!data.main) return <span className="text-[var(--status-warning-fg)]">No roster today</span>;
  return (
    <span>
      No. 1 SRT: <span className="text-[var(--color-primary-accessible)]">{data.main.name}</span>
    </span>
  );
}

function dutyWeekLabel(dutyWeekStart: string): string {
  return `${fmtIsoDate(dutyWeekStart)} – ${fmtIsoDate(addDaysIso(dutyWeekStart, 6))}`;
}

function RosterTodayDialog({
  data,
  isError,
  onClose,
}: {
  data: RosterSlotsToday | undefined;
  isError: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="modal"
      size="sm"
      ariaLabel="Today's breakdown roster"
      header={
        <div>
          <p className="font-display text-sm font-semibold text-ink">Breakdown Roster — today</p>
          <p className="mt-0.5 text-2xs text-neutral-500">
            {data ? `${fmtIsoDate(data.date)} · duty week ${dutyWeekLabel(data.dutyWeekStart)}` : '…'}
          </p>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="text-2xs text-neutral-500">No. 1 may assign, pend or cancel breakdown jobs.</p>
          <Link
            href={ROSTER_HREF}
            onClick={onClose}
            className="interactive shrink-0 rounded-lg bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-[var(--color-on-primary)] hover:brightness-95"
          >
            Open Breakdown Roster
          </Link>
        </div>
      }
    >
      <div className="px-5 py-4">
        <RosterTodayBody data={data} isError={isError} />
      </div>
    </Dialog>
  );
}

function RosterTodayBody({ data, isError }: { data: RosterSlotsToday | undefined; isError: boolean }) {
  if (isError) {
    return (
      <p className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
        Could not load today&apos;s roster.
      </p>
    );
  }
  if (!data) {
    return (
      <div className="flex justify-center py-6">
        <Spinner size="md" />
      </div>
    );
  }
  return (
    <ol className="flex flex-col gap-2" aria-label="Today's slots">
      {ROSTER_SLOTS.map((slot) => (
        <SlotRow key={slot} slot={slot} person={data[SLOT_KEY[slot]]} />
      ))}
    </ol>
  );
}

function SlotRow({ slot, person }: { slot: RosterSlot; person: RosterCrewMember | null }) {
  const lead = slot === 1;
  return (
    <li
      className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${
        lead
          ? 'border-[var(--color-primary)]/60 bg-[var(--color-primary)]/10'
          : 'border-[var(--color-warm-border)] bg-surface-raised'
      }`}
    >
      <span
        className={`w-12 shrink-0 font-mono text-2xs font-bold uppercase tracking-label ${
          lead ? 'text-[var(--color-primary-dark)]' : 'text-neutral-400'
        }`}
      >
        {SLOT_SHORT[slot]}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-sm font-semibold ${person ? 'text-ink' : 'text-neutral-400'}`}>
          {person?.name ?? 'Not rostered'}
        </span>
        <span className="block truncate text-2xs text-neutral-400">{SLOT_LABEL[slot]}</span>
      </span>
      {lead && <CrownIcon className="size-4 shrink-0 text-[var(--color-primary-accessible)]" />}
    </li>
  );
}

function CrownIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path d="M5 16L3 6l5.5 4L12 4l3.5 6L21 6l-2 10H5zm0 2h14v2H5v-2z" />
    </svg>
  );
}
