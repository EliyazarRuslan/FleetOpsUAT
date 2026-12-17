'use client';

import { computeNeedsYou, type NeedsYouCategory, type SlotsMap } from './needsYou';

/** Existing decision filters integrated into the full-width planner. */
export default function NeedsYouStrip({ slots, activeFilter, onFilter, backToBackOpen = 0 }: {
  slots: SlotsMap;
  activeFilter?: NeedsYouCategory | null;
  onFilter?: (cat: NeedsYouCategory | null) => void;
  /** OPEN Back-To-Backs (replacement still owed), from the ledger — any B job status. */
  backToBackOpen?: number;
}) {
  const counts = computeNeedsYou(slots);
  const { noPic, noReplacement, carried } = counts;
  const total = counts.total + backToBackOpen;
  if (total === 0) return null;

  const categories: { key: NeedsYouCategory; count: number; label: string }[] = [
    { key: 'no-pic', count: noPic, label: noPic === 1 ? 'job without CCE' : 'jobs without CCE' },
    { key: 'no-replacement', count: noReplacement, label: noReplacement === 1 ? 'replacement pending' : 'replacements pending' },
    { key: 'carried', count: carried, label: 'carried forward' },
    { key: 'back-to-back', count: backToBackOpen, label: backToBackOpen === 1 ? 'Back-To-Back open' : 'Back-To-Backs open' },
  ];

  const actions = (
    <div className="planner-review-actions">
      {categories.filter((item) => item.count > 0).map((item) => (
        <button
          key={item.key}
          type="button"
          aria-pressed={activeFilter === item.key}
          onClick={() => onFilter?.(activeFilter === item.key ? null : item.key)}
          className="interactive touch-hit cc-chip"
        >
          <span className="font-bold tabular-nums">{item.count}</span>
          <span>{item.label}</span>
        </button>
      ))}
      {activeFilter && (
        <button type="button" onClick={() => onFilter?.(null)} className="interactive touch-hit cc-focus h-8 rounded-md px-2 text-left text-sm font-medium text-neutral-600 underline underline-offset-2">Clear filter</button>
      )}
    </div>
  );

  return (
    <>
      <section aria-label={`${total} items need attention`} className="planner-review-desktop flat-toolbar hidden flex-wrap items-center gap-2">
        <h2 className="mr-1 text-sm font-semibold text-ink">Needs you</h2>
        {actions}
      </section>
      <details className="planner-review-mobile flat-toolbar">
        <summary className="interactive cursor-pointer py-1 text-sm font-semibold text-ink">Needs attention · {total}</summary>
        <div className="mt-2">{actions}</div>
      </details>
    </>
  );
}
