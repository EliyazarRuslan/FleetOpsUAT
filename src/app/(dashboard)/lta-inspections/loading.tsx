import Page from '@/components/ui/Page';

const STATS = ['overdue', 'due-soon', 'booked', 'pending'];
const ROWS = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'];

// Renders inside the dashboard shell and inside the same flat root as the page, so <main> padding and the
// sheet colour do not flip when the page arrives: shimmer lines split by rules on the 12/16px gutter, no boxed blocks.
export default function Loading() {
  return (
    <Page layout="flat">
      <div className="flat-band space-y-2" aria-hidden>
        <div className="h-3 w-24 animate-pulse rounded bg-[var(--color-warm-border)]" />
        <div className="h-6 w-64 animate-pulse rounded bg-[var(--color-warm-border)]" />
        <div className="h-3 w-80 animate-pulse rounded bg-[var(--color-warm-border)]" />
      </div>
      <div className="grid grid-cols-2 border-b border-[var(--color-warm-border)] md:grid-cols-4" aria-hidden>
        {STATS.map((k) => (
          <div key={k} className="flat-gutter space-y-2 border-l border-[var(--color-warm-border)] py-3 first:border-l-0">
            <div className="h-3 w-16 animate-pulse rounded bg-[var(--color-warm-border)]" />
            <div className="h-6 w-10 animate-pulse rounded bg-[var(--color-warm-border)]" />
          </div>
        ))}
      </div>
      <div className="divide-y divide-[var(--color-warm-border)] border-b border-[var(--color-warm-border)]" aria-hidden>
        {ROWS.map((k) => (
          <div key={k} className="flat-gutter py-3">
            <div className="h-4 w-full animate-pulse rounded bg-[var(--color-warm-border)]" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading LTA inspections</span>
    </Page>
  );
}
