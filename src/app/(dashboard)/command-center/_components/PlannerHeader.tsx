'use client';

import { todaySg, addDaysIso } from '@/lib/sgTime';
import type { PlannerView } from '../_lib/types';

interface PlannerHeaderProps {
  date: string;
  setDate: (d: string) => void;
  pics: string[];
  picFilter: string;
  setPicFilter: (s: string) => void;
  view: PlannerView;
  setView: (v: PlannerView) => void;
  onAddJob: () => void;
  /** Add Job preset with the Non-Recovery job type. */
  onAddNonRecovery: () => void;
  /** `canCreate` on the `detailing` module — false hides both job-creation buttons. */
  canCreate?: boolean;
}

/** The three planner surfaces, in toggle order. Icons stay in the header's
 *  1.8-stroke outline language. */
const VIEW_TABS: { key: PlannerView; label: string; title: string; icon: string }[] = [
  { key: 'table', label: 'Table', title: 'Table view', icon: 'M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5' },
  { key: 'kanban', label: 'Board', title: 'Board view', icon: 'M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v7h-4z' },
  { key: 'calendar', label: 'Calendar', title: 'Calendar view — jobs per day across the month', icon: 'M6.75 3v2.25M17.25 3v2.25M3.75 8.25h16.5M4.5 5.25h15a.75.75 0 01.75.75v13.5a.75.75 0 01-.75.75h-15a.75.75 0 01-.75-.75V6a.75.75 0 01.75-.75z' },
];

/** Goldbell Classic top bar: title, date nav, view toggle, Add Job, Job PIC filter. */
export default function PlannerHeader({ date, setDate, pics, picFilter, setPicFilter, view, setView, onAddJob, onAddNonRecovery, canCreate = true }: PlannerHeaderProps) {
  function prevDay() { setDate(addDaysIso(date, -1)); }
  function nextDay() { setDate(addDaysIso(date, 1)); }

  const todayIso = todaySg();
  const yesterdayIso = addDaysIso(todayIso, -1);
  const tomorrowIso = addDaysIso(todayIso, 1);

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
          {VIEW_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={view === tab.key}
              onClick={() => setView(tab.key)}
              className={`interactive inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
                view === tab.key ? 'bg-white text-charcoal' : 'text-neutral-500 hover:text-charcoal'
              }`}
              title={tab.title}
            >
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d={tab.icon} />
              </svg>
              {tab.label}
            </button>
          ))}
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
        {canCreate && (
          <>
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
              onClick={onAddNonRecovery}
              title="Add a Non-Recovery job — enter the vehicle details first"
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-700 hover:bg-amber-100 transition-colors"
            >
              <span className="size-1.5 rounded-full bg-[var(--color-gb-gold)]" aria-hidden />
              Non-Recovery
            </button>
          </>
        )}

        {pics.length > 0 && (
          <select aria-label="Filter by Job PIC" value={picFilter} onChange={(e) => setPicFilter(e.target.value)} className="h-8 rounded-lg bg-neutral-100 px-2 text-xs text-charcoal border-none focus:outline-none focus:ring-2 focus:ring-charcoal/30 ">
            <option value="">All Job PICs</option>
            {pics.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        )}
      </div>
    </div>
  );
}
