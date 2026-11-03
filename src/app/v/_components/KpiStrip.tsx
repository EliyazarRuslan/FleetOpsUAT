import { fmtHours } from '../_lib/jobPresentation';
import type { VendorKpis } from '../_lib/types';
import styles from './vendorShell.module.css';

interface Cell {
  label: string;
  value: string;
  note: string;
  /** Gold marker when the vendor has something to do. */
  urgent?: boolean;
}

function cellsOf(k: VendorKpis): Cell[] {
  return [
    { label: 'Quote needed', value: String(k.awaitingQuote), note: 'waiting on you', urgent: k.awaitingQuote > 0 },
    { label: 'Waiting for approval', value: String(k.pendingApproval), note: 'with Goldbell' },
    { label: 'Authorised', value: String(k.authorised), note: 'cleared to start' },
    { label: 'Avg approval', value: fmtHours(k.avgApprovalHours), note: 'quote to decision' },
  ];
}

// Fixed-height cells (h-28) so the skeleton and the figures occupy the same box.
const CELL = 'relative flex h-28 flex-col justify-between border-b border-r border-warm-border px-4 py-3 sm:px-5';
const GRID = '-mb-px -mr-px grid grid-cols-2 lg:grid-cols-4';

/** Four-column ledger header: counts in tabular figures under ruled labels. */
export default function KpiStrip({ kpis }: { kpis: VendorKpis | undefined }) {
  return (
    <section aria-label="Your numbers" className={`${styles.ledgerSheet} overflow-hidden`}>
      {kpis ? (
        <dl className={GRID}>
          {cellsOf(kpis).map((c) => (
            <div key={c.label} className={CELL}>
              {c.urgent && <span aria-hidden className="absolute inset-y-3 left-0 w-1 bg-primary" />}
              <dt className="text-mobile-label font-semibold uppercase tracking-label text-neutral-600">{c.label}</dt>
              <dd className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-3xl font-semibold tabular-nums text-charcoal">{c.value}</span>
                <span className="hidden text-right text-mobile-label text-neutral-500 sm:inline">{c.note}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className={GRID} data-testid="kpi-skeleton">
          <p className="sr-only">Loading your numbers</p>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} aria-hidden className={CELL}>
              <span className="h-3 w-24 animate-pulse rounded-sm bg-warm-border motion-reduce:animate-none" />
              <span className="h-8 w-14 animate-pulse rounded-sm bg-warm-border motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
