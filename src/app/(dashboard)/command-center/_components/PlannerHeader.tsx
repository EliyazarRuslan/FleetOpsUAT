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
}

/** Goldbell Classic top bar: title, date nav, view toggle, Add Job, PIC filter. */
export default function PlannerHeader({ date, setDate, pics, picFilter, setPicFilter, view, setView, onAddJob }: PlannerHeaderProps) {
  function prevDay() { const d = new Date(date); d.setDate(d.getDate() - 1); setDate(d.toISOString().slice(0, 10)); }
  function nextDay() { const d = new Date(date); d.setDate(d.getDate() + 1); setDate(d.toISOString().slice(0, 10)); }

  const todayIso = new Date().toISOString().slice(0, 10);
  const yesterdayIso = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); })();
  const tomorrowIso = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();

  return (
    <div className="overflow-hidden rounded-md border border-neutral-200 border-b-[3px] border-b-[var(--color-gb-gold)] bg-[var(--color-band-bg)] px-4 sm:px-5 py-4 text-[var(--color-band-fg)] space-y-3">
      {/* Mobile row 1 (<sm): Title + date nav. Desktop (md+): full row with Add Job */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto flex items-center gap-3">
          <span className="font-display flex size-8 items-center justify-center rounded-sm bg-[var(--color-gb-gold)] text-xs font-black text-black">GB</span>
          <div>
            <p className="text-xs uppercase tracking-eyebrow text-[var(--color-gb-gold)]">Goldbell · Fleet Ops</p>
            <h1 className="font-display text-xl font-semibold tracking-tight">Detailing Planner</h1>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button onClick={prevDay} className="inline-flex size-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20" aria-label="Previous day">
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" /></svg>
          </button>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="min-w-0 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold text-white border-none focus:outline-none focus:ring-2 focus:ring-white/30 [color-scheme:dark]"
          />
          <button onClick={nextDay} className="inline-flex size-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20" aria-label="Next day">
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
          </button>
        </div>

        {/* View toggle */}
        <div className="hidden sm:inline-flex rounded-lg bg-white/10 p-0.5" role="tablist" aria-label="View">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'table'}
            onClick={() => setView('table')}
            className={`interactive inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
              view === 'table' ? 'bg-white text-charcoal' : 'text-white/70 hover:text-white'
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
              view === 'kanban' ? 'bg-white text-charcoal' : 'text-white/70 hover:text-white'
            }`}
            title="Kanban view"
          >
            <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v7h-4z" />
            </svg>
            Kanban
          </button>
        </div>

        {/* Add Job — visible on md+ only; mobile shows it in row 2 */}
        <button
          onClick={onAddJob}
          className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--color-gb-gold)] px-3 text-xs font-semibold text-black hover:bg-[var(--color-gb-gold-deep)] transition-colors"
        >
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
          Add Job
        </button>
      </div>

      {/* Row 2: Quick date chips + PIC filter (+ Add Job on <sm) */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setDate(yesterdayIso)}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${date === yesterdayIso ? 'bg-white/20 text-white' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'}`}
        >
          Yesterday
        </button>
        <button
          onClick={() => setDate(todayIso)}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${date === todayIso ? 'bg-white/20 text-white' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'}`}
        >
          Today
        </button>
        <button
          onClick={() => setDate(tomorrowIso)}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${date === tomorrowIso ? 'bg-white/20 text-white' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'}`}
        >
          Tomorrow
        </button>

        {pics.length > 0 && (
          <select value={picFilter} onChange={(e) => setPicFilter(e.target.value)} className="h-8 rounded-lg bg-white/10 px-2 text-xs text-white border-none focus:outline-none focus:ring-2 focus:ring-white/30 [color-scheme:dark]">
            <option value="">All PICs</option>
            {pics.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        )}

        {/* Add Job on <sm — pushed to right of row 2 */}
        <button
          onClick={onAddJob}
          className="sm:hidden ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--color-gb-gold)] px-3 text-xs font-semibold text-black hover:bg-[var(--color-gb-gold-deep)] transition-colors"
        >
          <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
          Add Job
        </button>
      </div>
    </div>
  );
}
