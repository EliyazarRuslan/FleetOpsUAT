'use client';

/**
 * CapacityBar — segmented per-seat bar for a time slot.
 *
 * Replaces the plain "n/max" pill in the slot section header with a
 * visual pressure indicator. Green below 80%, amber at 80%+, red when
 * at or over capacity. Slots without a max (Returns/Waitlist/Breakdown)
 * fall back to a simple count pill.
 *
 * Drop-in: render this inside the slot header button of command-center/page.tsx
 * in place of the existing <span>{max ? `${count}/${max}` : count}</span>.
 */
export default function CapacityBar({
  count,
  max,
  passed = false,
}: {
  count: number;
  max?: number;
  /** Slot end time is in the past — dim the bar */
  passed?: boolean;
}) {
  // Untimed slot — just a count chip
  if (!max) {
    return (
      <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold">
        {count}
      </span>
    );
  }

  const over = count > max;
  const pct = Math.min(1, count / max);
  // Tone:  ≥100% = alert,  ≥80% = gold-deep,  else brand gold
  const tone =
    over || count >= max ? 'alert' : pct >= 0.8 ? 'gold-deep' : 'gold';

  const segFill = {
    gold: 'bg-[var(--color-gb-gold)]',
    'gold-deep': 'bg-[var(--color-gb-gold-deep)]',
    alert: 'bg-[var(--color-gb-alert)]',
  }[tone];

  const label = over
    ? `${count}/${max} · ${count - max} over`
    : count >= max
    ? `${count}/${max} · full`
    : pct >= 0.8
    ? `${count}/${max} · tight`
    : `${count}/${max}`;

  // Build segment array — one per seat, plus overflow indicators after max
  const seats = Array.from({ length: max }, (_, i) => i < count);
  const overflow = over ? count - max : 0;

  return (
    <span
      className={`flex items-center gap-2 ${passed ? 'opacity-50' : ''}`}
      aria-label={`Capacity ${count} of ${max}`}
    >
      <span className="flex items-center gap-[3px]" aria-hidden="true">
        {seats.map((filled, i) => (
          // react-doctor-disable-next-line react-doctor/no-array-index-as-key
          // Positional seat indicators in a fixed-length capacity bar — no semantic id; positions never reorder.
          <span
            key={i}
            className={`h-3.5 w-1.5 rounded-sm ${
              filled ? segFill : 'bg-neutral-100'
            }`}
          />
        ))}
        {Array.from({ length: overflow }).map((_, i) => (
          <span
            key={`o${i}`}
            className="h-3.5 w-1.5 rounded-sm bg-[var(--color-gb-alert)] ring-1 ring-[var(--color-gb-alert-soft)]"
          />
        ))}
      </span>
      <span className="text-xs font-semibold tabular-nums">{label}</span>
    </span>
  );
}
