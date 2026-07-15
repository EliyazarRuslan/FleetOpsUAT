'use client';

export type ModuleView = 'table' | 'board';

/**
 * Table | Board segmented control for the Vehicle Availability & Replacement
 * module. Mirrors the Command Center planner toggle styling; hidden below sm
 * by the caller (the board is horizontal-scroll heavy — table is the sensible
 * small-screen default).
 */
export default function ViewToggle({
  view,
  onChange,
}: {
  view: ModuleView;
  onChange: (v: ModuleView) => void;
}) {
  return (
    <div className="inline-flex rounded-lg bg-neutral-100 p-0.5" role="group" aria-label="View">
      <button
        type="button"
        aria-pressed={view === 'table'}
        onClick={() => onChange('table')}
        className={`interactive inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
          view === 'table' ? 'bg-white text-charcoal shadow-sm' : 'text-neutral-500 hover:text-charcoal'
        }`}
        title="Table view"
      >
        <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
        </svg>
        Table
      </button>
      <button
        type="button"
        aria-pressed={view === 'board'}
        onClick={() => onChange('board')}
        className={`interactive inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
          view === 'board' ? 'bg-white text-charcoal shadow-sm' : 'text-neutral-500 hover:text-charcoal'
        }`}
        title="Board view"
      >
        <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v7h-4z" />
        </svg>
        Board
      </button>
    </div>
  );
}
