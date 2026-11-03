export interface CapacityState {
  /** Fill width, 0–100. */
  pct: number;
  tone: 'neutral' | 'warning' | 'danger';
  /** "full", "2 over", or '' when there is room. */
  note: string;
}

/** Booked vs capacity → bar width, tone and an optional short note. */
export function capacityState(count: number, max: number): CapacityState {
  const pct = max > 0 ? Math.min(100, Math.round((count / max) * 100)) : 0;
  if (count > max) return { pct, tone: 'danger', note: `${count - max} over` };
  if (count === max) return { pct, tone: 'danger', note: 'full' };
  return { pct, tone: pct >= 80 ? 'warning' : 'neutral', note: '' };
}
