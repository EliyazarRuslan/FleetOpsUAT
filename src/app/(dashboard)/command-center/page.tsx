'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import NewJobModal from '@/components/dispatch/NewJobModal';
import SlotChecker from '@/components/dispatch/SlotChecker';
import StatusMenu from '@/components/ui/StatusMenu';
import { useJobUpdate } from '@/hooks/useJobMutation';

// ── Types ──────────────────────────────────────────────────
interface PlannerJob {
  id: string;
  sn: number;
  type: string | null;
  pic: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  replacementVehicle: string | null;
  customer: string | null;
  title: string;
  jobType: string;
  jobScope: string;
  status: string;
  priority: string;
  time: string | null;
  externalReference: string | null;
}

interface Section {
  id: string;
  label: string;
  variant: string;
  summary: { total: number; pending: number; inProgress: number; completed: number };
  jobs: PlannerJob[];
}

interface Breakdown {
  id: string;
  vehicleNumber: string;
  summary: string;
  severity: string;
  towRequired: boolean;
}

interface PlannerData {
  date: string;
  dateLabel: string;
  totalJobs: number;
  sections: Section[];
  breakdowns: Breakdown[];
  pics: { name: string; count: number }[];
  manpower: { projected: number; actual: number; names: string[] };
}

// ── Scope tag colors ───────────────────────────────────────
function scopeTag(scope: string) {
  const s = scope.toLowerCase();
  if (s.includes('open rental')) return { label: 'Open Rental', cls: 'bg-emerald-100 text-emerald-700' };
  if (s.includes('close rental') || s.includes('close')) return { label: 'Close Rental', cls: 'bg-red-100 text-red-700' };
  if (s.includes('svc') || s.includes('servicing')) return { label: 'SVC', cls: 'bg-sky-100 text-sky-700' };
  if (s.includes('lta')) return { label: 'LTA', cls: 'bg-amber-100 text-amber-700' };
  if (s.includes('bd') || s.includes('breakdown')) return { label: 'BD', cls: 'bg-red-200 text-red-800' };
  if (s.includes('accident')) return { label: 'Accident', cls: 'bg-red-100 text-red-700' };
  if (s.includes('wash')) return { label: 'Wash', cls: 'bg-cyan-100 text-cyan-700' };
  if (s.includes('replacement')) return { label: 'Replace', cls: 'bg-violet-100 text-violet-700' };
  return { label: scope.slice(0, 30), cls: 'bg-neutral-100 text-neutral-600' };
}

const JOB_STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'PENDING_QC', label: 'Pending QC' },
];

const STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-neutral-800 text-white',
  IN_PROGRESS: 'bg-sky-600 text-white',
  COMPLETED: 'bg-emerald-600 text-white',
  PENDING_QC: 'bg-amber-500 text-white',
  CANCELLED: 'bg-red-500 text-white',
};

// ── Component ──────────────────────────────────────────────
export default function CommandCenterPage() {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [picFilter, setPicFilter] = useState('');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [showNewJob, setShowNewJob] = useState(false);
  const [showSlotCheck, setShowSlotCheck] = useState(false);
  const updateJob = useJobUpdate();

  const queryParams = new URLSearchParams({
    date,
    ...(picFilter && { pic: picFilter }),
    ...(search && { q: search }),
  }).toString();

  const { data, isLoading, isError } = useQuery<{ success: boolean; data: PlannerData }>({
    queryKey: ['daily-planner', date, picFilter, search],
    queryFn: async () => {
      const res = await fetch(`/api/daily-planner?${queryParams}`);
      if (!res.ok) throw new Error('Failed to load');
      return res.json();
    },
    refetchInterval: 15_000,
  });

  const planner = data?.data;

  function toggleCollapse(id: string) {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function prevDay() {
    const d = new Date(date);
    d.setDate(d.getDate() - 1);
    setDate(d.toISOString().slice(0, 10));
  }

  function nextDay() {
    const d = new Date(date);
    d.setDate(d.getDate() + 1);
    setDate(d.toISOString().slice(0, 10));
  }

  return (
    <div className="space-y-3 animate-fade-in">
      {/* ── HEADER BAR ── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl bg-charcoal px-5 py-4 text-white">
        <h1 className="text-xl font-bold">GBCR Movement Detail</h1>
        <div className="flex items-center gap-2">
          <button onClick={prevDay} className="rounded-lg bg-white/10 px-3 py-1.5 text-xs hover:bg-white/20" aria-label="Previous day">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" /></svg>
          </button>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold text-white border-none focus:outline-none focus:ring-2 focus:ring-white/30 [color-scheme:dark]"
          />
          <button onClick={nextDay} className="rounded-lg bg-white/10 px-3 py-1.5 text-xs hover:bg-white/20" aria-label="Next day">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
          </button>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowNewJob(true)} className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25">+ Add Job</button>
          <button onClick={() => setShowSlotCheck(true)} className="rounded-lg bg-white/15 px-3 py-1.5 text-xs hover:bg-white/25">Slot Check</button>
        </div>
      </div>

      {/* ── MANPOWER BAR ── */}
      {planner && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-xs text-neutral-600">
          <span className="font-semibold text-charcoal">CCR Availability:</span>
          <span><span className="inline-block h-2 w-2 rounded-full bg-emerald-500 mr-1"></span><strong>{planner.manpower.actual}</strong> active</span>
          <span className="text-neutral-300">|</span>
          <span><span className="inline-block h-2 w-2 rounded-full bg-amber-400 mr-1"></span>{planner.manpower.projected} projected</span>
          <span className="text-neutral-300">|</span>
          <span className="text-neutral-400 truncate max-w-[400px]">{planner.manpower.names.join(', ')}</span>
        </div>
      )}

      {/* ── SEARCH + FILTER ── */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search vehicle, PIC, customer..."
          aria-label="Search jobs"
          className="h-9 flex-1 sm:max-w-xs rounded-xl border border-neutral-200 bg-white px-3 text-sm focus:border-charcoal focus:outline-none"
        />
        {search && (
          <button onClick={() => setSearch('')} className="text-xs text-neutral-500 hover:text-charcoal">Clear</button>
        )}
      </div>

      {/* ── SUMMARY STRIP ── */}
      {planner && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {planner.sections.map((s) => (
            <div
              key={s.id}
              className={`shrink-0 rounded-xl border bg-white px-4 py-2 text-center min-w-[100px] ${s.variant === 'returns' ? 'border-sky-200 bg-sky-50/50' : 'border-neutral-200'}`}
            >
              <div className="text-xl font-bold text-charcoal">{s.summary.total}</div>
              <div className="text-[10px] uppercase tracking-widest text-neutral-400">{s.id === 'returns' ? 'Returns' : s.label.split('hrs')[0]}</div>
            </div>
          ))}
          <div className="shrink-0 rounded-xl border border-red-200 bg-red-50/50 px-4 py-2 text-center min-w-[100px]">
            <div className="text-xl font-bold text-red-600">{planner.breakdowns.length}</div>
            <div className="text-[10px] uppercase tracking-widest text-red-500">Breakdowns</div>
          </div>
          <div className="shrink-0 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-center min-w-[100px]">
            <div className="text-xl font-bold text-charcoal">{planner.totalJobs}</div>
            <div className="text-[10px] uppercase tracking-widest text-neutral-400">Total</div>
          </div>
        </div>
      )}

      {/* ── PIC FILTER BAR ── */}
      {planner && planner.pics.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-neutral-400 mr-1">PIC:</span>
          <button
            onClick={() => setPicFilter('')}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${!picFilter ? 'bg-charcoal text-white' : 'bg-white border border-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}
          >
            All
          </button>
          {planner.pics.map((p) => (
            <button
              key={p.name}
              onClick={() => setPicFilter(picFilter === p.name ? '' : p.name)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${picFilter === p.name ? 'bg-charcoal text-white' : 'bg-white border border-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}
            >
              {p.name} <span className="opacity-50">({p.count})</span>
            </button>
          ))}
        </div>
      )}

      {/* ── BREAKDOWNS PINNED ── */}
      {planner && planner.breakdowns.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white text-sm font-bold">{planner.breakdowns.length}</div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-red-700">BREAKDOWN JOBS</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {planner.breakdowns.map((b) => (
                <span key={b.id} className="inline-flex items-center gap-1 rounded-lg bg-white border border-red-200 px-2 py-1 text-xs">
                  <strong>{b.vehicleNumber}</strong>
                  <span className="text-red-600 truncate max-w-[150px]">{b.summary}</span>
                  {b.towRequired && <span className="rounded bg-red-600 text-white px-1 text-[11px] font-bold">TOW</span>}
                </span>
              ))}
            </div>
          </div>
          <a href="/recoveries" className="shrink-0 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700">View All →</a>
        </div>
      )}

      {/* ── LOADING / ERROR ── */}
      {isLoading && (
        <div className="flex items-center justify-center py-20" role="status" aria-busy="true">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
        </div>
      )}

      {isError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Failed to load daily planner. Check connection.
        </div>
      )}

      {/* ── TIME SLOT SECTIONS ── */}
      {planner && planner.sections.map((section) => {
        const isCollapsed = collapsed[section.id];
        const isReturns = section.variant === 'returns';
        const headerCls = isReturns
          ? 'bg-sky-50 border-sky-200'
          : 'bg-amber-50 border-amber-200';
        const titleCls = isReturns ? 'text-sky-800' : 'text-amber-800';

        return (
          <div key={section.id}>
            {/* Section header */}
            <button
              onClick={() => toggleCollapse(section.id)}
              className={`flex w-full items-center justify-between gap-3 rounded-t-xl border px-4 py-2.5 ${headerCls} ${isCollapsed ? 'rounded-b-xl' : ''}`}
            >
              <div className="flex items-center gap-3">
                <span className="text-xs">{isCollapsed ? '▶' : '▼'}</span>
                <h2 className={`text-sm font-bold ${titleCls}`}>{section.label}</h2>
              </div>
              <div className="flex items-center gap-3 text-xs text-neutral-600">
                <span>{section.summary.total} jobs</span>
                {section.summary.completed > 0 && <span className="text-emerald-600">● {section.summary.completed} done</span>}
                {section.summary.inProgress > 0 && <span className="text-sky-600">● {section.summary.inProgress} active</span>}
                {section.summary.pending > 0 && <span>● {section.summary.pending} pending</span>}
              </div>
            </button>

            {/* Progress bar */}
            {!isCollapsed && section.summary.total > 0 && (
              <div className="h-1 bg-neutral-200">
                <div
                  className="h-1 bg-gradient-to-r from-emerald-500 via-sky-500 to-transparent"
                  style={{ width: `${((section.summary.completed + section.summary.inProgress) / section.summary.total) * 100}%` }}
                />
              </div>
            )}

            {/* Job table */}
            {!isCollapsed && (
              <>
                {section.jobs.length === 0 ? (
                  <div className="border border-t-0 border-neutral-200 rounded-b-xl bg-white px-4 py-6 text-center text-sm text-neutral-400">
                    No jobs in this slot
                  </div>
                ) : (
                  <>
                    {/* Desktop table */}
                    <div className="hidden md:block border border-t-0 border-neutral-200 rounded-b-xl overflow-hidden bg-white">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-neutral-50/80">
                            <th className="px-2 py-2 text-left label-th w-8">#</th>
                            <th className="px-2 py-2 text-left label-th w-12">Type</th>
                            <th className="px-2 py-2 text-left label-th">PIC</th>
                            <th className="px-2 py-2 text-left label-th">Vehicle</th>
                            <th className="px-2 py-2 text-left label-th">Repl</th>
                            <th className="px-2 py-2 text-left label-th">Customer / Company</th>
                            <th className="px-2 py-2 text-left label-th">Job Scope</th>
                            <th className="px-2 py-2 text-left label-th w-20">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {section.jobs.map((j) => {
                            const tag = scopeTag(j.jobScope);
                            return (
                              <tr key={j.id} className="hover:bg-neutral-50/50">
                                <td className="px-2 py-2 text-neutral-400">{j.sn}</td>
                                <td className="px-2 py-2">
                                  {j.type && (
                                    <span className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${j.type === 'PV' ? 'bg-indigo-100 text-indigo-700' : j.type === 'CV' ? 'bg-teal-100 text-teal-700' : 'bg-neutral-100 text-neutral-600'}`}>
                                      {j.type}
                                    </span>
                                  )}
                                </td>
                                <td className="px-2 py-2">
                                  <span className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium">{j.pic ?? '—'}</span>
                                </td>
                                <td className="px-2 py-2">
                                  <span className="font-bold text-charcoal">{j.vehicleNumber ?? '—'}</span>
                                </td>
                                <td className="px-2 py-2">
                                  {j.replacementVehicle ? (
                                    <span className="text-violet-600 font-semibold">→ {j.replacementVehicle}</span>
                                  ) : '—'}
                                </td>
                                <td className="px-2 py-2 text-neutral-600 max-w-[180px] truncate">{j.customer ?? '—'}</td>
                                <td className="px-2 py-2">
                                  <span className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${tag.cls}`}>{tag.label}</span>
                                </td>
                                <td className="px-2 py-2">
                                  <StatusMenu
                                    value={j.status}
                                    trigger={
                                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${STATUS_COLORS[j.status] ?? 'bg-neutral-100'}`}>
                                        {j.status === 'COMPLETED' ? 'DONE ✓' : j.status.replace(/_/g, ' ')}
                                      </span>
                                    }
                                    options={JOB_STATUS_OPTIONS.filter((o) => o.value !== j.status)}
                                    onSelect={(val) => updateJob.mutate({ jobId: j.id, payload: { status: val } })}
                                    ariaLabel={`Status: ${j.status}`}
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile cards */}
                    <div className="md:hidden border border-t-0 border-neutral-200 rounded-b-xl divide-y divide-neutral-100 bg-white">
                      {section.jobs.map((j) => {
                        const tag = scopeTag(j.jobScope);
                        return (
                          <div key={j.id} className="px-3 py-2.5 space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-charcoal text-sm">{j.vehicleNumber ?? '—'}</span>
                                  {j.type && <span className={`rounded-md px-1 py-0.5 text-[11px] font-semibold ${j.type === 'PV' ? 'bg-indigo-100 text-indigo-700' : 'bg-teal-100 text-teal-700'}`}>{j.type}</span>}
                                  <span className={`rounded-md px-1 py-0.5 text-[11px] font-semibold ${tag.cls}`}>{tag.label}</span>
                                </div>
                                <p className="text-xs text-neutral-500 truncate">{j.customer ?? j.title}</p>
                              </div>
                              <StatusMenu
                                value={j.status}
                                trigger={<span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_COLORS[j.status] ?? 'bg-neutral-100'}`}>{j.status === 'COMPLETED' ? '✓' : j.status.replace(/_/g, ' ')}</span>}
                                options={JOB_STATUS_OPTIONS.filter((o) => o.value !== j.status)}
                                onSelect={(val) => updateJob.mutate({ jobId: j.id, payload: { status: val } })}
                                ariaLabel={`Status: ${j.status}`}
                              />
                            </div>
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-neutral-500">
                              {j.pic && <span>PIC: {j.pic}</span>}
                              {j.replacementVehicle && <span className="text-violet-600 font-semibold">→ {j.replacementVehicle}</span>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        );
      })}

      {/* ── MODALS ── */}
      <NewJobModal isOpen={showNewJob} onClose={() => setShowNewJob(false)} />
      <SlotChecker isOpen={showSlotCheck} onClose={() => setShowSlotCheck(false)} />
    </div>
  );
}
