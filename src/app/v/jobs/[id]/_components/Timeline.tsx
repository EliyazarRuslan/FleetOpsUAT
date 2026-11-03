import { fmtSgDateTime } from '@/lib/sgTime';
import type { VendorTimelineEntry } from '../../../_lib/types';
import styles from '../../../_components/vendorShell.module.css';
import { orderTimeline, timelineLabel } from '../_lib/timeline';

/** Spec §16 live timeline as a ledger column: oldest first, latest entry marked current. */
export default function Timeline({ entries }: { entries: VendorTimelineEntry[] }) {
  const ordered = orderTimeline(entries);
  const last = ordered.length - 1;
  return (
    <section aria-labelledby="timeline-heading" className={`${styles.ledgerSheet} px-5 pb-5 pt-6`}>
      <h2 id="timeline-heading" className="font-display text-xl font-medium text-charcoal">Timeline</h2>
      {ordered.length === 0 ? (
        <p className="mt-3 text-mobile-support text-neutral-600">Nothing has happened on this job yet.</p>
      ) : (
        <ol className="relative mt-4 before:absolute before:inset-y-2 before:left-[0.4375rem] before:w-px before:bg-warm-border">
          {ordered.map((e, i) => {
            const current = i === last;
            return (
              <li
                key={`${e.kind}-${e.at}-${e.revision ?? ''}`}
                aria-current={current ? 'step' : undefined}
                className="relative grid grid-cols-[1rem_1fr] gap-x-3 pb-4 last:pb-0"
              >
                <span
                  aria-hidden
                  className={
                    'relative mt-1 size-3.5 rounded-full border-2 ' +
                    (current ? 'border-charcoal bg-primary' : 'border-neutral-400 bg-surface-raised')
                  }
                />
                <div className={current ? '-mx-2 rounded-md bg-command-hover-bg px-2 py-1' : 'py-1'}>
                  <p className={`text-mobile-support ${current ? 'font-semibold text-charcoal' : 'text-charcoal'}`}>
                    {timelineLabel(e)}
                    {current && <span className="sr-only"> (current)</span>}
                  </p>
                  <p className="text-mobile-label text-neutral-600">
                    <time dateTime={e.at} className="font-mono tabular-nums">{fmtSgDateTime(e.at)}</time>
                    {e.actor && <> · {e.actor}</>}
                  </p>
                  {e.note && (
                    <p className={`mt-1 border-l-2 pl-2 text-mobile-support ${e.kind === 'REJECTED' ? 'border-danger text-[var(--status-danger-fg)]' : 'border-warm-border text-neutral-600'}`}>
                      {e.note}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
