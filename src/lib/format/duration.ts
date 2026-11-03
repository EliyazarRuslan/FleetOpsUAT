// Compact elapsed-time labels: "45m", "1h 15m", "3d 6h". Two units at most,
// the larger first; a zero second unit is dropped ("2h", "3d").

const MIN_PER_HOUR = 60;
const MIN_PER_DAY = 1440;

/** Whole minutes → "3d 6h" / "1h 15m" / "45m"; '—' for junk or negatives. */
export function fmtDuration(minutes: number | null | undefined, fallback = '—'): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes < 0) return fallback;
  const total = Math.floor(minutes);
  if (total < MIN_PER_HOUR) return `${total}m`;
  if (total < MIN_PER_DAY) {
    const h = Math.floor(total / MIN_PER_HOUR);
    const m = total % MIN_PER_HOUR;
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(total / MIN_PER_DAY);
  const h = Math.floor((total % MIN_PER_DAY) / MIN_PER_HOUR);
  return h ? `${d}d ${h}h` : `${d}d`;
}
