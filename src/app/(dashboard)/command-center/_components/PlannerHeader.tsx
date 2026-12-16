'use client';

import Select from '@/components/ui/Select';
import { tablistKeyDown } from '@/components/ui/tabs';
import { todaySg, addDaysIso } from '@/lib/sgTime';
import type { PlannerView } from '../_lib/types';
import { VIEW_TABS } from '../_lib/plannerViews';
import { plannerDayLine } from '../_lib/plannerDisplay';

interface PlannerHeaderProps {
  date: string;
  setDate: (d: string) => void;
  pics: string[];
  picFilter: string;
  setPicFilter: (s: string) => void;
  view: PlannerView;
  setView: (v: PlannerView) => void;
  onAddJob: () => void;
  /** `canCreate` on the `detailing` module — false hides job creation. */
  canCreate?: boolean;
  isSaving?: boolean;
  /** Board day total (non-cancelled jobs dated `date`); undefined while loading. */
  dayTotal?: number;
}

function Chevron({ d }: { d: string }) {
  return (
    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

/** Prev / date / next as one 40px group, plus a jump back to today. */
function DateNav({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const todayIso = todaySg();
  return (
    <div className="flex items-center gap-2">
      <div className="cc-group">
        <button type="button" onClick={() => setDate(addDaysIso(date, -1))} className="dashboard-touch cc-group-btn cc-group-icon" aria-label="Previous day">
          <Chevron d="m15 18-6-6 6-6" />
        </button>
        <input
          id="planner-date"
          type="date"
          aria-label="Date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="cc-date-input"
        />
        <button type="button" onClick={() => setDate(addDaysIso(date, 1))} className="dashboard-touch cc-group-btn cc-group-icon" aria-label="Next day">
          <Chevron d="m9 18 6-6-6-6" />
        </button>
      </div>
      <button type="button" data-pill className="dashboard-touch cc-btn" onClick={() => setDate(todayIso)} disabled={date === todayIso}>
        Today
      </button>
    </div>
  );
}

function PicFilter({ pics, picFilter, setPicFilter }: Pick<PlannerHeaderProps, 'pics' | 'picFilter' | 'setPicFilter'>) {
  if (pics.length === 0) return null;
  const options = [{ value: '', label: 'All' }, ...pics.map((p) => ({ value: p, label: p }))];
  return (
    <div className="flex items-center gap-2 text-sm text-neutral-500">
      <span>Job PIC</span>
      <Select
        id="planner-pic"
        aria-label="Job PIC — filters the board and the backlog"
        options={options}
        value={picFilter}
        onChange={(e) => setPicFilter(e.target.value)}
        className="min-w-36"
      />
    </div>
  );
}

/** Table / Board / Calendar as one segmented 40px control (WAI-ARIA tabs). */
function ViewSwitch({ view, setView }: { view: PlannerView; setView: (v: PlannerView) => void }) {
  const onKeyDown = tablistKeyDown(VIEW_TABS.map((t) => t.id), view, setView);
  return (
    <div role="tablist" data-pill="joined" aria-label="Planner view" className="cc-group">
      {VIEW_TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === view}
          tabIndex={tab.id === view ? 0 : -1}
          data-pill
          data-tab-id={tab.id}
          onClick={() => setView(tab.id)}
          onKeyDown={onKeyDown}
          className="dashboard-touch cc-group-btn"
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** Page title with the day line, and the command bar: date, Job PIC, view, Add job. */
export default function PlannerHeader({ date, setDate, pics, picFilter, setPicFilter, view, setView, onAddJob, canCreate = true, isSaving = false, dayTotal }: PlannerHeaderProps) {
  return (
    <header className="flat-band flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="page-title">Command Center</h1>
        <p className="cc-caption">{plannerDayLine(date, dayTotal)}</p>
      </div>
      {/* Two groups that wrap as wholes, right-aligned: the day filters, then
          the view switch with Add job — never an orphaned button. */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {isSaving && <span className="text-sm text-neutral-500 animate-pulse" role="status">Saving…</span>}
          <DateNav date={date} setDate={setDate} />
          <PicFilter pics={pics} picFilter={picFilter} setPicFilter={setPicFilter} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ViewSwitch view={view} setView={setView} />
          {/* Recovery/Breakdown creation lives on the Recoveries page; replicated
              jobs still land on this board's Breakdown panel. */}
          {canCreate && (
            <button type="button" data-pill className="dashboard-touch cc-btn cc-btn-primary" onClick={onAddJob}>
              <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" d="M12 5v14M5 12h14" />
              </svg>
              Add job
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
