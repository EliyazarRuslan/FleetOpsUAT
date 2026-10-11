'use client';

import PageHeader from '@/components/ui/PageHeader';
import Tabs from '@/components/ui/tabs';
import Button from '@/components/ui/Button';
import { todaySg, addDaysIso } from '@/lib/sgTime';
import type { PlannerView } from '../_lib/types';
import { VIEW_TABS } from '../_lib/plannerViews';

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
}

const NAV_BTN =
  'interactive inline-flex size-9 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300 hover:text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal';

function Chevron({ d }: { d: string }) {
  return (
    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

/** Prev / date input / next, plus a jump back to today. */
function DateNav({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const todayIso = todaySg();
  return (
    <div className="flex items-center gap-1.5">
      <label htmlFor="planner-date" className="mr-1 text-sm font-medium text-neutral-600">Date</label>
      <button type="button" onClick={() => setDate(addDaysIso(date, -1))} className={NAV_BTN} aria-label="Previous day">
        <Chevron d="M15.75 19.5L8.25 12l7.5-7.5" />
      </button>
      <input
        id="planner-date"
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        className="h-9 min-w-0 rounded-lg border border-neutral-200 bg-white px-3 text-sm font-medium text-charcoal focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
      />
      <button type="button" onClick={() => setDate(addDaysIso(date, 1))} className={NAV_BTN} aria-label="Next day">
        <Chevron d="M8.25 4.5l7.5 7.5-7.5 7.5" />
      </button>
      <Button variant="command" size="sm" onClick={() => setDate(todayIso)} disabled={date === todayIso}>
        Today
      </Button>
    </div>
  );
}

function PicFilter({ pics, picFilter, setPicFilter }: Pick<PlannerHeaderProps, 'pics' | 'picFilter' | 'setPicFilter'>) {
  if (pics.length === 0) return null;
  return (
    <label className="flex items-center gap-2 text-sm font-medium text-neutral-600">
      Job PIC
      <select
        value={picFilter}
        onChange={(e) => setPicFilter(e.target.value)}
        className="h-9 rounded-lg border border-neutral-200 bg-white px-2 text-sm text-charcoal focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
      >
        <option value="">All Job PICs</option>
        {pics.map((p) => <option key={p} value={p}>{p}</option>)}
      </select>
    </label>
  );
}

/** Page header (title + Add job) and the planner toolbar: date, view, Job PIC filter. */
export default function PlannerHeader({ date, setDate, pics, picFilter, setPicFilter, view, setView, onAddJob, canCreate = true, isSaving = false }: PlannerHeaderProps) {
  const actions = (
    <>
      {isSaving && <span className="text-sm text-neutral-500 animate-pulse" role="status">Saving…</span>}
      {/* Recovery/Breakdown creation lives on the Recoveries page; replicated
          jobs still land on this board's Breakdown panel. */}
      {canCreate && <Button variant="primary" size="sm" onClick={onAddJob}>Add job</Button>}
    </>
  );
  return (
    <div className="space-y-4">
      <PageHeader title="Command Center" description="Detailing planner — the day's slots, backlog and breakdown jobs." actions={actions} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <DateNav date={date} setDate={setDate} />
        <Tabs items={VIEW_TABS} value={view} onChange={setView} ariaLabel="Planner view" />
        <PicFilter pics={pics} picFilter={picFilter} setPicFilter={setPicFilter} />
      </div>
    </div>
  );
}
