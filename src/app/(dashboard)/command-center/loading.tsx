import Page from '@/components/ui/Page';

const CELLS = ['a', 'b', 'c', 'd', 'e', 'f'];
const ROWS = ['a', 'b', 'c', 'd', 'e'];
const BAR = 'animate-pulse rounded bg-[var(--color-warm-border)]';

/** Mirrors the flat frame: header band, one KPI strip, toolbar, rows split by rules. */
export default function Loading() {
  return (
    <Page layout="flat">
      <div className="flat-band space-y-2" aria-hidden>
        <div className={`h-6 w-64 ${BAR}`} />
        <div className={`h-3 w-80 ${BAR}`} />
      </div>
      <div className="flat-band grid grid-cols-3 gap-4 md:grid-cols-6" aria-hidden>
        {CELLS.map((k) => (
          <div key={k} className={`h-12 ${BAR}`} />
        ))}
      </div>
      <div className="flat-toolbar" aria-hidden>
        <div className={`h-10 w-72 ${BAR}`} />
      </div>
      <div className="flat-rows" aria-hidden>
        {ROWS.map((k) => (
          <div key={k} className="flat-section">
            <div className={`h-5 w-full ${BAR}`} />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading command center</span>
    </Page>
  );
}
