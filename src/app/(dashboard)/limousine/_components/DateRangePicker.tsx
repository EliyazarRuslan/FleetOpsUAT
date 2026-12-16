'use client';

import { useEffect, useRef, useState } from 'react';
import { formatJobDate } from '@/lib/limousineTrip';

/** YYYY-MM-DD bounds; '' = open. */
export interface DateRange { from: string; to: string }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
/** Popover size (w-72 / min-h-[21.25rem]), to keep it on screen (it is position: fixed, so no card's overflow clips it). */
const POP_W = 288;
const POP_H = 340;
const GAP = 4;
const todayYmd = () => { const n = new Date(); return ymd(n.getFullYear(), n.getMonth(), n.getDate()); };

/** The month's days in Monday-first weeks; null pads the first week. */
function monthCells(year: number, month: number): (string | null)[] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  return [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => ymd(year, month, i + 1))];
}

/** "Time range" — a button that pops out a calendar: click the first date, then the second. */
export default function DateRangePicker({ id, label = 'Time range', value, onChange }: {
  id: string; label?: string; value: DateRange; onChange: (next: DateRange) => void;
}) {
  const [open, setOpen] = useState(false);
  // The first date clicked, waiting for the second.
  const [pending, setPending] = useState<string | null>(null);
  const [view, setView] = useState({ year: 0, month: 0 });
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  /** Under the button, or above it when the window has no room below; kept inside the window. */
  function place() {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = r.bottom + GAP + POP_H <= window.innerHeight || r.top - GAP - POP_H < 0;
    setPos({
      top: below ? r.bottom + GAP : r.top - GAP - POP_H,
      left: Math.max(GAP, Math.min(r.left, window.innerWidth - POP_W - GAP)),
    });
  }

  const close = () => { setOpen(false); setPending(null); };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) { setOpen(false); setPending(null); } };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setPending(null); } };
    // Follow the button when the page scrolls or the window resizes.
    const onMove = () => place();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  function toggle() {
    if (open) { close(); return; }
    const [y, m] = (value.from || todayYmd()).split('-').map(Number);
    setView({ year: y, month: m - 1 });
    place();
    setOpen(true);
  }
  function shift(by: number) {
    const d = new Date(view.year, view.month + by, 1);
    setView({ year: d.getFullYear(), month: d.getMonth() });
  }
  function pick(day: string) {
    if (!pending) { setPending(day); return; }
    const [from, to] = pending <= day ? [pending, day] : [day, pending];
    onChange({ from, to });
    close();
  }

  const hasRange = Boolean(value.from || value.to);
  const summary = !hasRange ? 'Any date'
    : value.from === value.to ? formatJobDate(value.from)
    : `${value.from ? formatJobDate(value.from) : '…'} – ${value.to ? formatJobDate(value.to) : '…'}`;
  const [lo, hi] = pending ? [pending, pending] : [value.from, value.to];
  const popId = `${id}-calendar`;

  return (
    <div ref={rootRef} className="relative flex flex-col gap-1.5">
      <span id={`${id}-label`} className="label-th">{label}</span>
      <div className="flex items-center gap-1">
        <button ref={buttonRef} id={id} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls={popId} aria-labelledby={`${id}-label ${id}`} onClick={toggle}
          className="interactive touch-hit inline-flex h-10 min-w-52 items-center gap-2 rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 text-left text-sm text-ink">
          <svg className="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path strokeLinecap="round" d="M3 10h18M8 3v4M16 3v4" /></svg>
          <span className="truncate">{summary}</span>
        </button>
        {hasRange && <button type="button" aria-label="Clear time range" title="Clear" onClick={() => onChange({ from: '', to: '' })}
          className="interactive touch-hit inline-flex size-10 items-center justify-center rounded-md border border-[var(--color-control-border)] bg-surface-raised text-sm text-neutral-600 hover:text-ink">✕</button>}
      </div>
      {open && (
        // Native <dialog> rendered NON-modally (`open`, not showModal()) so the
        // filter bar keeps its context; fixed under the trigger. Escape and
        // outside-click close it (effect above).
        <dialog open id={popId} aria-label="Choose a time range" style={{ top: pos.top, left: pos.left }}
          className="fixed z-50 m-0 w-72 min-h-[21.25rem] rounded-lg border border-[var(--color-warm-border)] bg-surface-overlay p-3 text-ink shadow-[var(--shadow-overlay)]">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="interactive touch-hit inline-flex size-8 items-center justify-center rounded-md hover:bg-[var(--color-muted-bg)]">‹</button>
            <p className="text-sm font-semibold" aria-live="polite">{MONTHS[view.month]} {view.year}</p>
            <button type="button" aria-label="Next month" onClick={() => shift(1)} className="interactive touch-hit inline-flex size-8 items-center justify-center rounded-md hover:bg-[var(--color-muted-bg)]">›</button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {WEEKDAYS.map((d) => <span key={d} aria-hidden="true" className="py-1 text-2xs font-semibold text-neutral-500">{d}</span>)}
            {monthCells(view.year, view.month).map((day, i) => {
              if (!day) return <span key={`pad-${i}`} />;
              const end = day === lo || day === hi;
              const inside = Boolean(lo && hi && day > lo && day < hi);
              return (
                <button key={day} type="button" aria-label={formatJobDate(day)} aria-pressed={end || inside} onClick={() => pick(day)}
                  className={`interactive h-8 rounded-md text-sm ${end ? 'bg-[var(--color-primary)] font-semibold text-[var(--color-on-primary)]' : inside ? 'bg-[var(--color-primary-100)]' : 'hover:bg-[var(--color-muted-bg)]'}`}>
                  {Number(day.slice(8))}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-neutral-500" aria-live="polite">{pending ? `From ${formatJobDate(pending)} — now pick the end date.` : 'Pick the start date.'}</p>
        </dialog>
      )}
    </div>
  );
}
