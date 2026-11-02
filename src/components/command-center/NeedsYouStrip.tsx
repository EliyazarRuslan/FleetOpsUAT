'use client';

import { computeNeedsYou, type NeedsYouCategory, type SlotsMap } from './needsYou';

/** Existing decision filters integrated into the full-width planner. */
export default function NeedsYouStrip({ slots, activeFilter, onFilter }: {
  slots: SlotsMap;
  activeFilter?: NeedsYouCategory | null;
  onFilter?: (cat: NeedsYouCategory | null) => void;
}) {
  const { noPic, noReplacement, carried, total } = computeNeedsYou(slots);
  if (total === 0) return null;

  const categories: { key: NeedsYouCategory; count: number; label: string }[] = [
    { key: 'no-pic', count: noPic, label: noPic === 1 ? 'job without CCE' : 'jobs without CCE' },
    { key: 'no-replacement', count: noReplacement, label: noReplacement === 1 ? 'replacement pending' : 'replacements pending' },
    { key: 'carried', count: carried, label: 'carried forward' },
  ];

  const actions = (
    <div className="planner-review-actions">
      {categories.filter((item) => item.count > 0).map((item) => (
        <button
          key={item.key}
          type="button"
          aria-pressed={activeFilter === item.key}
          onClick={() => onFilter?.(activeFilter === item.key ? null : item.key)}
          className={`interactive inline-flex min-h-11 items-center gap-2 rounded-sm border border-warm-border px-3 py-2 text-left text-xs ${activeFilter === item.key ? 'bg-primary-100 text-charcoal' : 'bg-white text-neutral-600 hover:bg-primary-50'}`}
        >
          <span className="font-semibold tabular-nums text-charcoal">{item.count}</span>
          <span className="flex-1">{item.label}</span>
          <svg aria-hidden="true" className="size-4 shrink-0 text-neutral-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="m9 6 6 6-6 6" /></svg>
        </button>
      ))}
      {activeFilter && (
        <button type="button" onClick={() => onFilter?.(null)} className="interactive min-h-11 px-3 py-2 text-left text-xs font-semibold text-neutral-600 underline underline-offset-2">Clear filter</button>
      )}
    </div>
  );

  return (
    <>
      <section aria-label={`${total} items need attention`} className="planner-review planner-review-desktop hidden">
        <h2 className="inline-flex items-center gap-2 text-xs font-semibold text-charcoal"><span aria-hidden="true" className="size-2 rounded-full bg-primary" />Review</h2>
        {actions}
      </section>
      <details className="planner-review-mobile rounded-sm border border-warm-border bg-muted-bg p-3">
        <summary className="interactive cursor-pointer py-1 text-sm font-semibold text-charcoal">Needs attention · {total}</summary>
        {actions}
      </details>
    </>
  );
}
