'use client';

import type { ReactNode } from 'react';
import { todaySg, addDaysIso } from '@/lib/sgTime';
import type { PlannerView } from '../_lib/types';

interface PlannerHeaderProps {
  date: string;
  setDate: (d: string) => void;
  onAddJob: () => void;
  /** `canCreate` on the `detailing` module — false hides both job-creation buttons. */
  canCreate?: boolean;
}

interface PlannerFiltersProps {
  pics: string[];
  picFilter: string;
  setPicFilter: (s: string) => void;
  view: PlannerView;
  setView: (v: PlannerView) => void;
  /** Table-view controls (saved views, column shortcut); rendered after the view toggle. */
  tableControls?: ReactNode;
}

/** The three planner surfaces, in toggle order. Icons stay in the header's
 *  1.8-stroke outline language. */
const VIEW_TABS: { key: PlannerView; label: string; title: string; icon: string }[] = [
  { key: 'table', label: 'Table', title: 'Table view', icon: 'M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5' },
  { key: 'kanban', label: 'Board', title: 'Board view', icon: 'M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v7h-4z' },
  { key: 'calendar', label: 'Calendar', title: 'Calendar view — jobs per day across the month', icon: 'M6.75 3v2.25M17.25 3v2.25M3.75 8.25h16.5M4.5 5.25h15a.75.75 0 01.75.75v13.5a.75.75 0 01-.75.75h-15a.75.75 0 01-.75-.75V6a.75.75 0 01.75-.75z' },
];

/** Plain page heading and a compact operational toolbar. */
export default function PlannerHeader({ date, setDate, onAddJob, canCreate = true }: PlannerHeaderProps) {
  const todayIso = todaySg();
  return (
    <section aria-label="Planner controls" className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">Command Center</h1>
        <p className="mt-1 text-sm text-neutral-500">Daily detailing, dispatch and vehicle movements.</p>
      </div>
      <div className="flex max-w-full flex-wrap items-center gap-2">
        <div className="flex max-w-full items-center gap-2">
          <button type="button" onClick={() => setDate(addDaysIso(date, -1))} className="interactive inline-flex size-11 shrink-0 items-center justify-center rounded-sm border border-warm-border bg-surface-raised hover:bg-muted-bg" aria-label="Previous day">
            <svg aria-hidden="true" className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" /></svg>
          </button>
          <input type="date" aria-label="Planner date" value={date} onChange={(e) => setDate(e.target.value)} className="h-11 min-w-0 rounded-sm border border-warm-border bg-surface-raised px-3 text-sm font-medium text-ink" />
          <button type="button" onClick={() => setDate(addDaysIso(date, 1))} className="interactive inline-flex size-11 shrink-0 items-center justify-center rounded-sm border border-warm-border bg-surface-raised hover:bg-muted-bg" aria-label="Next day">
            <svg aria-hidden="true" className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9 6l6 6-6 6" /></svg>
          </button>
        </div>
        <button type="button" onClick={() => setDate(todayIso)} aria-pressed={date === todayIso} className="interactive min-h-11 rounded-sm border border-warm-border bg-surface-raised px-3 text-sm font-medium text-ink hover:bg-muted-bg">Today</button>
        {canCreate && (
          <button type="button" onClick={onAddJob} className="interactive inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-[var(--color-on-primary)] hover:bg-primary-dark">
            <svg aria-hidden="true" className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" d="M12 5v14m7-7H5" /></svg>
            Add Job
          </button>
        )}
      </div>
    </section>
  );
}

/** Job PIC and view controls belong beside the search field on the work surface. */
export function PlannerFilters({ pics, picFilter, setPicFilter, view, setView, tableControls }: PlannerFiltersProps) {
  return (
    <div className="planner-commandbar flex min-w-0 max-w-full flex-wrap items-center gap-2">
      {pics.length > 0 && (
        <select aria-label="Filter by Job PIC" value={picFilter} onChange={(e) => setPicFilter(e.target.value)} className="h-11 min-w-0 max-w-full rounded-sm border border-warm-border bg-surface-raised px-3 text-sm text-ink">
          <option value="">All Job PICs</option>
          {pics.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      )}
      <div className="flex max-w-full gap-1" role="group" aria-label="Planner view">
        {VIEW_TABS.map((tab) => (
          <button key={tab.key} type="button" aria-pressed={view === tab.key} onClick={() => setView(tab.key)} className="planner-view interactive inline-flex min-h-11 items-center gap-2 border-b-2 border-transparent px-3 text-xs font-semibold text-neutral-500 hover:bg-muted-bg hover:text-ink" title={tab.title}>
            <svg aria-hidden="true" className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}><path strokeLinecap="round" strokeLinejoin="round" d={tab.icon} /></svg>
            {tab.label}
          </button>
        ))}
      </div>
      {tableControls}
    </div>
  );
}
