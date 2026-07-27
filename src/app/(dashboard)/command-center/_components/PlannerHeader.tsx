'use client';

interface PlannerHeaderProps {
  date: string;
  setDate: (d: string) => void;
  pics: string[];
  picFilter: string;
  setPicFilter: (s: string) => void;
  view: 'table' | 'kanban';
  setView: (v: 'table' | 'kanban') => void;
  onAddJob: () => void;
  /** Add Job preset with the Recovery job type. */
  onAddRecovery: () => void;
  /** Add Job preset with the Non-Recovery job type. */
  onAddNonRecovery: () => void;
}

/** Goldbell Classic top bar: title, date nav, view toggle, Add Job, PIC filter. */
export default function PlannerHeader({ date, setDate, pics, picFilter, setPicFilter, view, setView, onAddJob, onAddRecovery, onAddNonRecovery }: PlannerHeaderProps) {
  function prevDay() { const d = new Date(date); d.setDate(d.getDate() - 1); setDate(d.toISOString().slice(0, 10)); }
  function nextDay() { const d = new Date(date); d.setDate(d.getDate() + 1); setDate(d.toISOString().slice(0, 10)); }

  const todayIso = new Date().toISOString().slice(0, 10);
  const yesterdayIso = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); })();
  const tomorrowIso = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();

  return (
    <div className="overflow-hidden rounded-md border border-neutral-200 border-b-[3px] border-b-[var(--color-gb-gold)] bg-[var(--color-band-bg)] px-4 sm:px-5 py-2.5 text-[var(--color-band-fg)] space-y-2">
      {/* Mobile row 1 (<sm): Title + date nav. Desktop (md+): full row with Add Job */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto flex items-center gap-3">
          <span className="font-display flex size-7 items-center justify-center rounded-sm bg-[var(--color-gb-gold)] text-xs font-black text-black">GB</span>
          <div>
            <p className="text-[10px] leading-tight uppercase tracking-eyebrow text-[var(--color-gb-gold)]">Goldbell · Fleet Ops</p>
            <h1 className="font-display text-lg leading-tight font-semibold tracking-tight">Detailing Planner</h1>
          </div>
        </div>

        {/* Right column: date nav + view toggle on top, quick date chips below */}
        <div className="flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={prevDay} className="inline-flex size-9 items-center justify-center rounded-lg bg-neutral-100 hover:bg-neutral-200" aria-label="Previous day">
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" /></svg>
          </button>
          <input
            type="date"
            aria-label="Planner date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="min-w-0 rounded-lg bg-neutral-100 px-3 py-1.5 text-sm font-semibold text-charcoal border-none focus:outline-none focus:ring-2 focus:ring-charcoal/30 "
          />
          <button type="button" onClick={nextDay} className="inline-flex size-9 items-center justify-center rounded-lg bg-neutral-100 hover:bg-neutral-200" aria-label="Next day">
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
          </button>
        </div>

        {/* View toggle */}
        <div className="hidden sm:inline-flex rounded-lg bg-neutral-100 p-0.5" role="tablist" aria-label="View">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'table'}
            onClick={() => setView('table')}
            className={`interactive inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
              view === 'table' ? 'bg-white text-charcoal' : 'text-neutral-500 hover:text-charcoal'
            }`}
            title="Table view"
          >
            <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
            </svg>
            Table
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'kanban'}
            onClick={() => setView('kanban')}
            className={`interactive inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
              view === 'kanban' ? 'bg-white text-charcoal' : 'text-neutral-500 hover:text-charcoal'
            }`}
            title="Board view"
          >
            <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v7h-4z" />
            </svg>
            Board
          </button>
        </div>
        </div>

        {/* Quick date chips — under the date nav / view toggle */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDate(yesterdayIso)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${date === yesterdayIso ? 'bg-neutral-200 text-charcoal' : 'bg-neutral-50 text-neutral-500 hover:bg-neutral-100 hover:text-charcoal'}`}
          >
            Yesterday
          </button>
          <button
            type="button"
            onClick={() => setDate(todayIso)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${date === todayIso ? 'bg-neutral-200 text-charcoal' : 'bg-neutral-50 text-neutral-500 hover:bg-neutral-100 hover:text-charcoal'}`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setDate(tomorrowIso)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${date === tomorrowIso ? 'bg-neutral-200 text-charcoal' : 'bg-neutral-50 text-neutral-500 hover:bg-neutral-100 hover:text-charcoal'}`}
          >
            Tomorrow
          </button>
        </div>
        </div>
      </div>

      {/* Row 2: job-creation actions + CCE filter */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onAddJob}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--color-gb-gold)] px-3 text-xs font-semibold text-black hover:bg-[var(--color-gb-gold-deep)] transition-colors"
        >
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
          Add Job
        </button>
        <button
          type="button"
          onClick={onAddRecovery}
          title="Add a Recovery job — enter the vehicle details first"
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-red-300 bg-red-50 px-3 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors"
        >
          <span className="size-1.5 rounded-full bg-red-500" aria-hidden />
          Recovery
        </button>
        <button
          type="button"
          onClick={onAddNonRecovery}
          title="Add a Non-Recovery job — enter the vehicle details first"
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-700 hover:bg-amber-100 transition-colors"
        >
          <span className="size-1.5 rounded-full bg-[var(--color-gb-gold)]" aria-hidden />
          Non-Recovery
        </button>

        {pics.length > 0 && (
          <select aria-label="Filter by PIC" value={picFilter} onChange={(e) => setPicFilter(e.target.value)} className="h-8 rounded-lg bg-neutral-100 px-2 text-xs text-charcoal border-none focus:outline-none focus:ring-2 focus:ring-charcoal/30 ">
            <option value="">All CCEs</option>
            {pics.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}
