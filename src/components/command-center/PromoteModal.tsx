'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface PromoteTarget {
  key: string;
  label: string;
  maxSlots: number;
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
  '1330': 15 * 60,
};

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
  const today = new Date();
  const todayIso = today.toISOString().slice(0, 10);
  const tomorrowDate = new Date(today);
  tomorrowDate.setDate(today.getDate() + 1);
  const tomorrowIso = tomorrowDate.toISOString().slice(0, 10);

  const dateChoices: { value: string; label: string }[] = [
    { value: todayIso, label: `Today · ${today.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' })}` },
    { value: tomorrowIso, label: `Tomorrow · ${tomorrowDate.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' })}` },
  ];

  const [date, setDate] = useState(todayIso);
  const [slot, setSlot] = useState<string | null>(null);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!mounted) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // SSR-safe portal mount flag.
    // react-doctor-disable-next-line react-doctor/no-adjust-state-on-prop-change -- `mounted` is a one-time client-mount flag for the createPortal gate, not state synced from a prop.
    setMounted(true); // eslint-disable-line react-hooks/set-state-in-effect -- one-time client-mount flag for the createPortal gate; pre-existing pattern, flagged after react-hooks plugin bump
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    // Lock body scroll while modal is open so the page behind doesn't move.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  const remainingBySlot = capacityByDate[date] ?? {};

  const isToday = date === todayIso;
  const currentMins = today.getHours() * 60 + today.getMinutes();

  if (!mounted) return null;

  const modal = (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 animate-fade-in"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- hand-managed createPortal + body scroll lock + z-[60] stacking; a native <dialog> in the top layer would change stacking against concurrent z-index layers; matches the suppressed Dialog primitive's top-layer vs z-index layering rationale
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
                  <span className="rounded-sm bg-[var(--color-primary-50)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-label text-[var(--color-primary-dark)]">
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
                const remaining = remainingBySlot[m.key] ?? m.maxSlots;
                const full = remaining <= 0;
                const cutoff = SLOT_CUTOFFS_MIN[m.key];
                const pastCutoff = isToday && cutoff != null && currentMins >= cutoff;
                const blocked = full || pastCutoff;
                const statusLabel = pastCutoff
                  ? 'Past cutoff'
                  : full
                  ? 'Full'
                  : `${remaining} left`;
                const statusClass = pastCutoff || full
                  ? 'text-[var(--color-gb-alert)]'
                  : remaining <= 2
                  ? 'text-[var(--color-warning)]'
                  : 'text-neutral-500';
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => !blocked && setSlot(m.key)}
                    disabled={blocked}
                    title={pastCutoff ? `Cutoff ${Math.floor(cutoff / 60).toString().padStart(2, '0')}:${(cutoff % 60).toString().padStart(2, '0')} passed for today` : undefined}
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
