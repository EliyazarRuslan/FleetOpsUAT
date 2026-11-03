import type { EarlyJobView } from '@/lib/claims/earlyStart';

/** A held Early Job $25 (LATE): struck through until Traffic decides (D7, R4). */
export default function EarlyJobHeldNote({ view }: { view: EarlyJobView }) {
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-2 text-mobile-label">
      <span className="font-semibold text-neutral-500 line-through">${view.amount} Early Job</span>
      <span className="font-semibold text-[var(--status-warning-fg)]">
        {view.capReached ? `Held — you already have an early $${view.amount} today` : 'Held — Traffic reviewing'}
      </span>
    </p>
  );
}
