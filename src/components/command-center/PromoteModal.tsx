'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { todaySg, addDaysIso, fmtIsoDayLabel, sgMinutesOfDay } from '@/lib/sgTime';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface PromoteTarget {
  key: string;
  label: string;
  /** Absent for the uncapped rail lanes (Close Rental, Test Drive) — they hold
   *  no appointment time, so they can never be full or past a cutoff. */
  maxSlots?: number;
}

interface Props {
  vehicleNumber: string | null;
  /** Job's own date string (YYYY-MM-DD) for default pre-select */
  currentDate: string;
  /** Slots available today by key → remaining capacity */
  capacityByDate: Record<string, Record<string, number>>;
  slotMeta: PromoteTarget[];
  onClose: () => void;
  onConfirm: (targetDate: string, targetSlot: string) => void;
}

// Slot cutoff thresholds in minutes since midnight (same as server).
// Only enforced for today.
const SLOT_CUTOFFS_MIN: Record<string, number> = {
  '0930': 11 * 60,
  '1130': 14 * 60,
  // 1330 deliberately absent — the last slot of the day stays promotable
  // after 14:00 (Traffic keeps filling it until the day ends).
};

/** "31 Jul" for a yyyy-MM-dd date, in Singapore time. */
const chipLabel = (iso: string) => fmtIsoDayLabel(iso, { day: 'numeric', month: 'short' });

/**
 * Promote modal for Wait List — pick a destination date and slot.
 * `capacityByDate['YYYY-MM-DD']['0930']` holds remaining seats. Slots with zero
 * remaining capacity render disabled.
 */
export default function PromoteModal({
  vehicleNumber,
  capacityByDate,
  slotMeta,
  onClose,
  onConfirm,
}: Props) {
  useLockBodyScroll();
  const todayIso = todaySg();
  const tomorrowIso = addDaysIso(todayIso, 1);

  const dateChoices: { value: string; label: string }[] = [
    { value: todayIso, label: `Today · ${chipLabel(todayIso)}` },
    { value: tomorrowIso, label: `Tomorrow · ${chipLabel(tomorrowIso)}` },
  ];

  const [date, setDate] = useState(todayIso);
  const [slot, setSlot] = useState<string | null>(null);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!mounted) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  // Trap activates on `mounted` — the portal renders null until then.
  useFocusTrap(mounted, overlayRef, { onEscape: onClose });

  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- SSR portal gate: first client render must match the server's null before the portal mounts
  useEffect(() => {
    // SSR-safe portal mount flag.
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- `mounted` is a one-time client-mount flag for the createPortal gate, not state synced from a prop.
    setMounted(true); // eslint-disable-line react-hooks/set-state-in-effect -- one-time client-mount flag for the createPortal gate; pre-existing pattern, flagged after react-hooks plugin bump
  }, []);

  const remainingBySlot = capacityByDate[date] ?? {};

  const isToday = date === todayIso;
  const currentMins = sgMinutesOfDay();

  if (!mounted) return null;

  const modal = (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 animate-fade-in backdrop-blur-sm"
      onClick={onClose}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- hand-managed createPortal + body scroll lock + z-50 stacking; a native <dialog> in the top layer would change stacking against concurrent z-index layers; matches the suppressed Dialog primitive's top-layer vs z-index layering rationale
      role="dialog"
      aria-modal="true"
      aria-labelledby="promote-modal-title"
    >
      <div
        className="max-h-[90vh] overflow-y-auto overscroll-contain w-full max-w-md rounded-xl border border-neutral-200 bg-white shadow-2xl animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        role="document"
      >
        <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-5 py-4 text-[var(--color-band-fg)]">
          <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
            Promote · Wait List
          </p>
          <h2 id="promote-modal-title" className="font-display mt-1 text-xl font-semibold tracking-tight">
            {vehicleNumber || 'Job'}
          </h2>
        </div>

        <div className="space-y-5 p-5">
          <div>
            <p className="label-section mb-2 text-[var(--color-gb-ink-soft)]">Target date</p>
            <div className="grid grid-cols-2 gap-2">
              {dateChoices.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => setDate(d.value)}
                  className={`interactive rounded-md border px-3 py-2 text-left text-sm font-semibold transition-colors ${
                    date === d.value
                      ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
                      : 'border-neutral-200 text-neutral-600 hover:border-[var(--color-primary)]/50'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <div className="mt-2">
              <label className="flex items-center gap-2 rounded-md border border-neutral-200 px-3 py-2 text-xs text-neutral-600 focus-within:border-[var(--color-primary)]">
                <span className="font-semibold uppercase tracking-label text-[var(--color-gb-ink-soft)]">Pick date</span>
                <input
                  type="date"
                  value={date}
                  min={todayIso}
                  onChange={(e) => {
                    if (e.target.value) setDate(e.target.value);
                  }}
                  className="flex-1 bg-transparent text-sm text-charcoal outline-none font-mono"
                />
                {date !== todayIso && date !== tomorrowIso && (
                  <span className="rounded-sm bg-[var(--color-primary-50)] px-1.5 py-0.5 text-3xs font-bold uppercase tracking-label text-[var(--color-primary-dark)]">
                    Custom
                  </span>
                )}
              </label>
            </div>
          </div>

          <div>
            <p className="label-section mb-2 text-[var(--color-gb-ink-soft)]">Target slot</p>
            <div className="grid gap-2">
              {slotMeta.map((m) => {
                // Uncapped lane: no seat count, no cutoff, never blocked.
                const uncapped = m.maxSlots == null;
                const remaining = uncapped ? Infinity : remainingBySlot[m.key] ?? m.maxSlots;
                const full = !uncapped && remaining <= 0;
                const cutoff = uncapped ? undefined : SLOT_CUTOFFS_MIN[m.key];
                const pastCutoff = isToday && cutoff != null && currentMins >= cutoff;
                const blocked = full || pastCutoff;
                const statusLabel = uncapped
                  ? 'Uncapped lane'
                  : pastCutoff
                  ? 'Past cutoff'
                  : full
                  ? 'Full'
                  : `${remaining} left`;
                const statusClass = pastCutoff || full
                  ? 'text-[var(--color-gb-alert)]'
                  : !uncapped && remaining <= 2
                  ? 'text-[var(--color-warning)]'
                  : 'text-neutral-500';
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => !blocked && setSlot(m.key)}
                    disabled={blocked}
                    title={pastCutoff && cutoff != null ? `Cutoff ${Math.floor(cutoff / 60).toString().padStart(2, '0')}:${(cutoff % 60).toString().padStart(2, '0')} passed for today` : undefined}
                    className={`interactive flex items-center justify-between rounded-md border px-3 py-2 text-left text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      slot === m.key
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
                        : 'border-neutral-200 text-neutral-700 hover:border-[var(--color-primary)]/50'
                    }`}
                  >
                    <span>{m.label}</span>
                    <span className={`font-mono text-xs ${statusClass}`}>
                      {statusLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="interactive rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!slot}
              onClick={() => slot && onConfirm(date, slot)}
              className="interactive rounded-md bg-[var(--color-primary)] px-4 py-1.5 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-40"
            >
              Promote
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
