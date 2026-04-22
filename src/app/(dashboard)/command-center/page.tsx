'use client';

import { useState, useCallback, useRef, useEffect, Fragment } from 'react';
import { toast } from '@/components/ui/Toast';
import Button from '@/components/ui/Button';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

// ── Types ──────────────────────────────────────────────────
interface DetailingJob {
  id: string;
  sn: number;
  jobType: string | null;
  pitstopOrderId: string | null;
  jobPic: string | null;
  username: string | null;
  contactNumber: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel: string | null;
  backToBack: string | null;
  company: string | null;
  address: string | null;
  jobTime: string | null;
  jobScope: string | null;
  sendToWorkshop: string | null;
  pickUpBy: string | null;
  retBy: string | null;
  remarks: string | null;
  rplVehLocation: string | null;
  userEmail: string | null;
  detailId: string | null;
  detailLink: string | null;
  jobTiming: string | null;
  jobCreationDate: string | null;
  dateOfActualDetail: string | null;
  status: string;
  taskStatus: string | null;
}

interface DetailingResponse {
  success: boolean;
  data: {
    date: string;
    slots: Record<string, DetailingJob[]>;
    summary: { total: number; picCount: number; completed: number };
    pics: string[];
  };
}

const SLOT_META: { key: string; label: string; maxSlots?: number }[] = [
  { key: '0930', label: '0930 - 1000', maxSlots: 9 },
  { key: '1130', label: '1130 - 1200', maxSlots: 9 },
  { key: '1330', label: '1330 - 1400', maxSlots: 7 },
  { key: 'RETURNS', label: 'Returns' },
  { key: 'WAITLIST', label: 'Wait List' },
  { key: 'BREAKDOWN', label: 'Breakdown' },
];

const STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'COMPLETED', label: 'Ready' },
];

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Ready',
};

const STATUS_BADGE: Record<string, string> = {
  PENDING: 'bg-neutral-100 text-neutral-600',
  IN_PROGRESS: 'bg-amber-100 text-amber-700',
  COMPLETED: 'bg-emerald-100 text-emerald-700',
};

const STATUS_ROW: Record<string, string> = {};

const TASK_OPTIONS = [
  { value: '', label: '—' },
  { value: 'TO_DO', label: 'To Do' },
  { value: 'DONE', label: 'Done' },
];

const TASK_ROW: Record<string, string> = {
  TO_DO: 'bg-amber-100/70 hover:bg-amber-100',
  DONE: 'bg-emerald-100/70 hover:bg-emerald-100',
};

const TASK_BADGE: Record<string, string> = {
  TO_DO: 'bg-amber-100 text-amber-700',
  DONE: 'bg-emerald-100 text-emerald-700',
};

function s(v: unknown): string { return String(v ?? ''); }

// ── Inline edit helpers ────────────────────────────────────
function EditCell({ value, jobId, field, onSave }: { value: string; jobId: string; field: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const commit = useCallback(() => { if (draft.trim() !== value.trim()) onSave(jobId, field, draft.trim()); setEditing(false); }, [draft, value, jobId, field, onSave]);
  if (!editing) return (
    <button type="button" aria-label={`Edit ${field}`} className="cursor-pointer rounded px-1 -mx-1 hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 min-w-[1.5rem] inline-block text-xs text-left" onClick={() => { setDraft(value); setEditing(true); }} title="Click to edit">
      {value || <span className="text-neutral-300">—</span>}
    </button>
  );
  return <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} className="w-full rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus:ring-1 focus:ring-amber-400" />;
}

function EditArea({ value, jobId, field, onSave }: { value: string; jobId: string; field: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const commit = useCallback(() => { if (draft.trim() !== value.trim()) onSave(jobId, field, draft.trim()); setEditing(false); }, [draft, value, jobId, field, onSave]);
  if (!editing) return (
    <button type="button" aria-label={`Edit ${field}`} className="cursor-pointer rounded px-1 py-0.5 text-xs text-neutral-700 whitespace-pre-wrap break-words min-h-[1.2rem] hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 transition-colors text-left w-full" onClick={() => { setDraft(value); setEditing(true); }} title="Click to edit">
      {value || <span className="text-neutral-300 italic">—</span>}
    </button>
  );
  return <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} rows={3} className="w-full rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-amber-400 resize-y" />;
}

function PickupByCell({ value, runners, jobId, onSave }: { value: string; runners: string[]; jobId: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const options = Array.from(new Set([...runners, value].filter(Boolean)));

  if (!editing) {
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setEditing(true); }}
        className="rounded px-1 -mx-1 text-xs text-neutral-600 hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 min-w-[1.5rem] inline-block text-left"
        title="Click to set Pick Up By"
      >
        {value || <span className="text-neutral-300">—</span>}
      </button>
    );
  }

  return (
    <select
      autoFocus
      value={value}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => setEditing(false)}
      onChange={(e) => {
        const next = e.target.value;
        if (next !== value) onSave(jobId, 'pickUpBy', next);
        setEditing(false);
      }}
      onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); }}
      className="h-9 sm:h-7 rounded-md border border-amber-300 bg-amber-50 px-1.5 text-xs outline-none focus:ring-1 focus:ring-amber-400"
    >
      <option value="">— unassigned —</option>
      {options.map((p) => <option key={p} value={p}>{p}</option>)}
    </select>
  );
}

function PicCell({ value }: { value: string }) {
  // PIC fixed at creation from the logged-in user's account — no reassignment.
  return (
    <span className="inline-block rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
      {value || <span className="text-neutral-400">—</span>}
    </span>
  );
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">{label}</span>
      <div className="mt-0.5">{children}</div>
    </div>
  );
}

// ── New job inline form ────────────────────────────────────
function useCurrentUserName(): string {
  const { data } = useQuery<{ success: boolean; user?: { full_name?: string; email?: string } }>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    staleTime: 5 * 60_000,
  });
  return data?.user?.full_name || data?.user?.email || '';
}

function NewJobForm({ date, timeSlot, currentCount, maxSlots, onClose, onCreated }: { date: string; timeSlot: string; currentCount: number; maxSlots?: number; onClose: () => void; onCreated: () => void }) {
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [company, setCompany] = useState('');
  const [jobScope, setJobScope] = useState('');
  const jobPic = useCurrentUserName();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!vehicleNumber.trim()) return;
    setError('');

    setSaving(true);
    try {
      const res = await fetch('/api/detailing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, timeSlot, vehicleNumber: vehicleNumber.trim(), company: company.trim(), jobScope: jobScope.trim(), jobPic: jobPic.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || 'Failed to add job');
        return;
      }
      if (data?.data?.movedToWaitlist) {
        toast('Slot is full. Job has been automatically moved to Wait List.');
      }
      onCreated();
      onClose();
    } finally { setSaving(false); }
  };

  return (
    <tr className="bg-emerald-50/60">
      <td colSpan={9} className="px-4 py-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-32">
            <label className="label-th block mb-1">Vehicle Number</label>
            <input autoFocus value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} className="h-9 sm:h-7 w-full min-w-0 rounded-lg border border-neutral-200 bg-white px-2 text-xs focus:border-charcoal focus:outline-none" />
          </div>
          <div className="min-w-0 flex-1 basis-40">
            <label className="label-th block mb-1">Company</label>
            <input value={company} onChange={(e) => setCompany(e.target.value)} className="h-9 sm:h-7 w-full min-w-0 rounded-lg border border-neutral-200 bg-white px-2 text-xs focus:border-charcoal focus:outline-none" />
          </div>
          <div className="min-w-0 flex-1 basis-40">
            <label className="label-th block mb-1">Job Scope</label>
            <input value={jobScope} onChange={(e) => setJobScope(e.target.value)} className="h-9 sm:h-7 w-full min-w-0 rounded-lg border border-neutral-200 bg-white px-2 text-xs focus:border-charcoal focus:outline-none" />
          </div>
          <div className="min-w-0 flex-1 basis-32">
            <label className="label-th block mb-1">PIC</label>
            <input value={jobPic} readOnly className="h-9 sm:h-7 w-full min-w-0 rounded-lg border border-neutral-200 bg-neutral-50 px-2 text-xs text-neutral-600 focus:outline-none" />
          </div>
          <Button onClick={save} disabled={saving || !vehicleNumber.trim()} loading={saving}>
            {saving ? 'Saving...' : 'Add'}
          </Button>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {maxSlots && <span className="text-xs text-neutral-400">{currentCount}/{maxSlots} slots used</span>}
          {error && <span className="text-xs text-red-600 font-semibold">{error}</span>}
        </div>
      </td>
    </tr>
  );
}

// ── Main page ──────────────────────────────────────────────
export default function CommandCenterPage() {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [picFilter, setPicFilter] = useState('');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addingSlot, setAddingSlot] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createModalSlot, setCreateModalSlot] = useState<string | undefined>(undefined);

  const queryParams = new URLSearchParams({
    date,
    ...(picFilter && { pic: picFilter }),
    ...(search && { q: search }),
  }).toString();

  const { data, isLoading, isError, isFetching, refetch } = useQuery<DetailingResponse>({
    queryKey: ['detailing', date, picFilter, search],
    queryFn: async () => {
      const res = await fetch(`/api/detailing?${queryParams}`);
      if (!res.ok) throw new Error('Failed to load');
      return res.json();
    },
    refetchInterval: 60_000,
    staleTime: 10_000,
  });

  const { data: runnersData } = useQuery<{ success: boolean; data: { id: number; name: string }[] }>({
    queryKey: ['pickup-runners'],
    queryFn: async () => {
      const res = await fetch('/api/settings/pickup-runners');
      return res.json();
    },
    staleTime: 60_000,
  });
  const runners = runnersData?.data?.map((r) => r.name) ?? [];

  // ── Optimistic PATCH mutation ────────────────────────────
  const mutation = useMutation({
    mutationFn: async ({ id, key, value }: { id: string; key: string; value: string }) => {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, [key]: value }),
      });
      if (!res.ok) throw new Error('Save failed');
      return res.json();
    },
    onMutate: async ({ id, key, value }) => {
      await queryClient.cancelQueries({ queryKey: ['detailing'] });
      const prev = queryClient.getQueryData<DetailingResponse>(['detailing', date, picFilter, search]);
      queryClient.setQueryData<DetailingResponse>(['detailing', date, picFilter, search], (old) => {
        if (!old) return old;
        const newSlots = { ...old.data.slots };
        for (const slotKey of Object.keys(newSlots)) {
          newSlots[slotKey] = newSlots[slotKey].map((j) =>
            j.id === id ? { ...j, [key]: value } : j,
          );
        }
        return { ...old, data: { ...old.data, slots: newSlots } };
      });
      return { prev };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(['detailing', date, picFilter, search], ctx.prev);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['detailing'] }),
  });

  const handleSave = useCallback((id: string, key: string, value: string) => {
    mutation.mutate({ id, key, value });
  }, [mutation]);

  const detail = data?.data;
  const summary = detail?.summary;
  const completionPct = summary && summary.total > 0 ? Math.round((summary.completed / summary.total) * 100) : 0;

  function prevDay() { const d = new Date(date); d.setDate(d.getDate() - 1); setDate(d.toISOString().slice(0, 10)); }
  function nextDay() { const d = new Date(date); d.setDate(d.getDate() + 1); setDate(d.toISOString().slice(0, 10)); }
  function toggleCollapse(key: string) { setCollapsed((prev) => ({ ...prev, [key]: !prev[key] })); }

  return (
    <div className="page-container space-y-3 animate-fade-in">
      {/* ── HEADER BAR ── */}
      <div className="rounded-2xl bg-charcoal px-4 sm:px-5 py-4 text-white space-y-3">
        {/* Mobile row 1 (<sm): Title + date nav. Desktop (md+): full row with Add Job */}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold mr-auto">Detailing Planner</h1>

          <div className="flex items-center gap-1.5">
            <button onClick={prevDay} className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20" aria-label="Previous day">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" /></svg>
            </button>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="min-w-0 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold text-white border-none focus:outline-none focus:ring-2 focus:ring-white/30 [color-scheme:dark]"
            />
            <button onClick={nextDay} className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20" aria-label="Next day">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
            </button>
          </div>

          {/* Add Job — visible on md+ only; mobile shows it in row 2 */}
          <button
            onClick={() => { setCreateModalSlot(undefined); setShowCreateModal(true); }}
            className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-charcoal hover:bg-primary-hover transition-colors"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
            Add Job
          </button>
        </div>

        {/* Row 2: Quick date chips + PIC filter (+ Add Job on <sm) */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => { const d = new Date(); d.setDate(d.getDate() - 1); setDate(d.toISOString().slice(0, 10)); }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${date === (() => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); })() ? 'bg-white/20 text-white' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'}`}
          >
            Yesterday
          </button>
          <button
            onClick={() => setDate(new Date().toISOString().slice(0, 10))}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${date === new Date().toISOString().slice(0, 10) ? 'bg-white/20 text-white' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'}`}
          >
            Today
          </button>
          <button
            onClick={() => { const d = new Date(); d.setDate(d.getDate() + 1); setDate(d.toISOString().slice(0, 10)); }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${date === (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })() ? 'bg-white/20 text-white' : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'}`}
          >
            Tomorrow
          </button>

          {detail && detail.pics.length > 0 && (
            <select value={picFilter} onChange={(e) => setPicFilter(e.target.value)} className="h-8 rounded-lg bg-white/10 px-2 text-xs text-white border-none focus:outline-none focus:ring-2 focus:ring-white/30 [color-scheme:dark]">
              <option value="">All PICs</option>
              {detail.pics.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          )}

          {/* Add Job on <sm — pushed to right of row 2 */}
          <button
            onClick={() => { setCreateModalSlot(undefined); setShowCreateModal(true); }}
            className="sm:hidden ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-charcoal hover:bg-primary-hover transition-colors"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
            Add Job
          </button>
        </div>
      </div>

      {/* ── SUMMARY STRIP ── */}
      {summary && (
        <>
          {/* Mobile: 2-col grid */}
          <div className="grid grid-cols-2 gap-2 md:hidden">
            <div className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-center">
              <div className="text-lg font-bold text-charcoal leading-tight">{summary.total}</div>
              <div className="text-[10px] uppercase tracking-widest text-neutral-400">Total Jobs</div>
            </div>
            <div className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-center">
              <div className="text-lg font-bold text-charcoal leading-tight">{summary.picCount}</div>
              <div className="text-[10px] uppercase tracking-widest text-neutral-400">PICs</div>
            </div>
            <div className="col-span-2 rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-center">
              <div className="text-lg font-bold text-emerald-700 leading-tight">{completionPct}%</div>
              <div className="text-[10px] uppercase tracking-widest text-emerald-600">Ready</div>
            </div>
            {detail && SLOT_META.map((sm) => {
              const count = (detail.slots[sm.key] ?? []).length;
              return (
                <div key={sm.key} className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-center">
                  <div className="text-lg font-bold text-charcoal leading-tight">{count}</div>
                  <div className="text-[10px] uppercase tracking-widest text-neutral-400 truncate">{sm.label}</div>
                </div>
              );
            })}
            {mutation.isPending && <span className="col-span-2 text-center text-xs text-neutral-400 animate-pulse">Saving...</span>}
          </div>

          {/* md+: horizontal rail with right-edge gradient fade */}
          <div className="hidden md:block relative">
            <div className="flex gap-2 overflow-x-auto pb-1 pr-8">
              <div className="shrink-0 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-center min-w-[100px]">
                <div className="text-xl font-bold text-charcoal">{summary.total}</div>
                <div className="text-xs uppercase tracking-widest text-neutral-400">Total Jobs</div>
              </div>
              <div className="shrink-0 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-center min-w-[100px]">
                <div className="text-xl font-bold text-charcoal">{summary.picCount}</div>
                <div className="text-xs uppercase tracking-widest text-neutral-400">PICs</div>
              </div>
              <div className="shrink-0 rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-2 text-center min-w-[100px]">
                <div className="text-xl font-bold text-emerald-700">{completionPct}%</div>
                <div className="text-xs uppercase tracking-widest text-emerald-600">Ready</div>
              </div>
              {detail && SLOT_META.map((sm) => {
                const count = (detail.slots[sm.key] ?? []).length;
                return (
                  <div key={sm.key} className="shrink-0 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-center min-w-[80px]">
                    <div className="text-xl font-bold text-charcoal">{count}</div>
                    <div className="text-xs uppercase tracking-widest text-neutral-400">{sm.label}</div>
                  </div>
                );
              })}
              {mutation.isPending && <span className="self-center text-xs text-neutral-400 animate-pulse">Saving...</span>}
            </div>
            {/* Right-edge fade hints at overflow */}
            <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-neutral-50 to-transparent" />
          </div>
        </>
      )}

      {/* ── SEARCH BAR + INLINE STATUS ── */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vehicle, company, scope, driver..."
              className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 pr-9 text-xs focus:border-charcoal focus:outline-none"
            />
            {isLoading && (
              <div className="absolute inset-y-0 right-2 flex items-center" role="status" aria-busy="true" aria-label="Loading">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
              </div>
            )}
          </div>

          {/* Compact inline error pill — toolbar-level, not page-dominant */}
          {isError && (
            <div
              role="alert"
              className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50/70 px-3 py-1 text-[13px] text-red-700"
            >
              <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
              </svg>
              <span>Couldn’t load detailing data.</span>
              <button
                type="button"
                onClick={() => refetch()}
                disabled={isFetching}
                className="font-semibold underline underline-offset-2 hover:text-red-800 disabled:opacity-60"
              >
                {isFetching ? 'Retrying…' : 'Retry'}
              </button>
            </div>
          )}
        </div>

        {/* Slim top progress bar — initial load only */}
        {isLoading && !detail && (
          <div
            role="status"
            aria-label="Loading detailing data"
            className="h-0.5 w-full overflow-hidden rounded-full bg-neutral-100"
          >
            <div className="h-full w-1/3 animate-pulse rounded-full bg-charcoal/60" />
          </div>
        )}
      </div>

      {/* ── TIME SLOT SECTIONS ── */}
      {SLOT_META.map((sm) => {
        const jobs = detail?.slots[sm.key] ?? [];
        const isCollapsed = !!collapsed[sm.key];

        return (
          <div key={sm.key}>
            {/* Section header — dark bg, white text, collapsible */}
            <button
              onClick={() => toggleCollapse(sm.key)}
              aria-expanded={!collapsed[sm.key]}
              aria-controls={`slot-panel-${sm.key}`}
              className={`flex w-full items-center justify-between gap-3 rounded-t-xl bg-charcoal px-4 py-2.5 text-white ${isCollapsed ? 'rounded-b-xl' : ''}`}
            >
              <div className="flex items-center gap-3">
                <svg className={`h-4 w-4 transition-transform ${isCollapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
                <h2 className="text-sm font-bold tracking-wide">{sm.label}</h2>
              </div>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${sm.maxSlots && jobs.length >= sm.maxSlots ? 'bg-red-500 text-white' : 'bg-white/20'}`}>
                {sm.maxSlots ? `${jobs.length}/${sm.maxSlots}` : jobs.length}
              </span>
            </button>

            {!isCollapsed && (
              <div id={`slot-panel-${sm.key}`}>
                {!detail && isLoading ? (
                  <div className="border border-t-0 border-neutral-200 rounded-b-xl bg-white px-4 py-3 space-y-2">
                    <div className="skeleton h-4 w-3/4" />
                    <div className="skeleton h-4 w-1/2" />
                  </div>
                ) : !detail && isError ? (
                  <div className="border border-t-0 border-neutral-200 rounded-b-xl bg-white px-4 py-4 text-center text-[13px] text-neutral-500">
                    <span className="text-red-600">Failed to load</span>
                    <button
                      type="button"
                      onClick={() => refetch()}
                      disabled={isFetching}
                      className="ml-2 font-semibold text-charcoal underline underline-offset-2 hover:text-neutral-700 disabled:opacity-60"
                    >
                      {isFetching ? 'Retrying…' : 'Retry'}
                    </button>
                  </div>
                ) : jobs.length === 0 && addingSlot !== sm.key ? (
                  <div className="border border-t-0 border-neutral-200 rounded-b-xl bg-white px-4 py-6 text-center text-sm italic text-neutral-400">
                    No jobs in this slot — click + to add
                    <button onClick={() => setAddingSlot(sm.key)} className="ml-2 not-italic text-charcoal font-semibold hover:underline">+ Add</button>
                  </div>
                ) : (
                  <div className="border border-t-0 border-neutral-200 rounded-b-xl overflow-hidden bg-white">
                    {/* ── Mobile card view ── */}
                    <div className="md:hidden divide-y divide-neutral-100">
                      {/* Mobile add job button */}
                      <div className="px-4 py-2 bg-neutral-50/60 flex justify-end">
                        <button
                          onClick={() => { setCreateModalSlot(sm.key); setShowCreateModal(true); }}
                          className="flex items-center gap-1.5 rounded-lg bg-charcoal px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-700 transition-colors"
                        >
                          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                          Add Job
                        </button>
                      </div>
                      {jobs.map((j) => {
                        const isExpanded = expandedId === j.id;
                        return (
                          <div key={j.id}>
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : j.id)}
                              aria-expanded={isExpanded}
                              className={`w-full text-left px-4 py-3 transition-colors ${TASK_ROW[s(j.taskStatus)] ?? 'hover:bg-neutral-50/50'}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className="font-bold text-charcoal text-sm">{s(j.vehicleNumber) || '—'}</p>
                                    {s(j.taskStatus) && (
                                      <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${TASK_BADGE[s(j.taskStatus)] ?? 'bg-neutral-100 text-neutral-500'}`}>
                                        {s(j.taskStatus) === 'DONE' ? 'Done' : 'To Do'}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-neutral-500 mt-0.5 truncate">
                                    {s(j.company) || '—'}
                                    {s(j.jobPic) && <span className="text-neutral-400"> · PIC {s(j.jobPic)}</span>}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[j.status] ?? 'bg-neutral-100 text-neutral-600'}`}>
                                    {STATUS_LABEL[j.status] ?? j.status.replace(/_/g, ' ')}
                                  </span>
                                  <svg className={`h-4 w-4 text-neutral-400 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                                </div>
                              </div>
                              {(s(j.pickUpBy) || s(j.replacementVehicle)) && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                                  {s(j.pickUpBy) && (
                                    <span className="inline-block rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-700">
                                      Pickup: {s(j.pickUpBy)}
                                    </span>
                                  )}
                                  {s(j.replacementVehicle) && (
                                    <span className="inline-block rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 border border-sky-100">
                                      Repl: {s(j.replacementVehicle)}
                                    </span>
                                  )}
                                </div>
                              )}
                            </button>

                            {isExpanded && (
                              <div className="bg-neutral-50/60 border-t border-neutral-100 px-4 py-3 space-y-3">
                                <div className="grid grid-cols-2 gap-3 text-xs">
                                  <FieldRow label="Task">
                                    <select
                                      value={s(j.taskStatus)}
                                      onChange={(e) => handleSave(j.id, 'taskStatus', e.target.value)}
                                      className={`h-9 w-full rounded-lg border border-neutral-200 px-1.5 text-xs font-semibold focus:border-charcoal focus:outline-none ${TASK_BADGE[s(j.taskStatus)] ?? 'bg-neutral-50 text-neutral-400'}`}
                                    >
                                      {TASK_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                                      ))}
                                    </select>
                                  </FieldRow>
                                  <FieldRow label="Status">
                                    <select
                                      value={j.status}
                                      onChange={(e) => handleSave(j.id, 'status', e.target.value)}
                                      className={`h-9 w-full rounded-lg border border-neutral-200 px-2 text-xs font-semibold focus:border-charcoal focus:outline-none ${STATUS_BADGE[j.status] ?? ''}`}
                                    >
                                      {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                    </select>
                                  </FieldRow>
                                  <FieldRow label="Pick Up By">
                                    <PickupByCell value={s(j.pickUpBy)} runners={runners} jobId={j.id} onSave={handleSave} />
                                  </FieldRow>
                                  <FieldRow label="Replacement">
                                    {s(j.replacementVehicle) ? (
                                      <span className="text-xs font-semibold text-charcoal">{s(j.replacementVehicle)}</span>
                                    ) : (
                                      <a href={`/replacements?assign=${encodeURIComponent(s(j.vehicleNumber))}`} className="text-xs text-neutral-500 hover:text-charcoal underline">+ Assign</a>
                                    )}
                                  </FieldRow>
                                  <div className="col-span-2">
                                    <FieldRow label="Job Scope">
                                      <EditArea value={s(j.jobScope)} jobId={j.id} field="jobScope" onSave={handleSave} />
                                    </FieldRow>
                                  </div>
                                  <FieldRow label="Vehicle Model">
                                    <EditCell value={s(j.vehicleModel)} jobId={j.id} field="vehicleModel" onSave={handleSave} />
                                  </FieldRow>
                                  <FieldRow label="Job Time">
                                    <EditCell value={s(j.jobTime)} jobId={j.id} field="jobTime" onSave={handleSave} />
                                  </FieldRow>
                                  <FieldRow label="Username">
                                    <EditCell value={s(j.username)} jobId={j.id} field="username" onSave={handleSave} />
                                  </FieldRow>
                                  <FieldRow label="Contact">
                                    <EditCell value={s(j.contactNumber)} jobId={j.id} field="contactNumber" onSave={handleSave} />
                                  </FieldRow>
                                  <div className="col-span-2">
                                    <FieldRow label="Address">
                                      <EditCell value={s(j.address)} jobId={j.id} field="address" onSave={handleSave} />
                                    </FieldRow>
                                  </div>
                                  <div className="col-span-2">
                                    <FieldRow label="Remarks">
                                      <EditArea value={s(j.remarks)} jobId={j.id} field="remarks" onSave={handleSave} />
                                    </FieldRow>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* ── Desktop table view (md+) ── */}
                    <table className="hidden md:table w-full text-xs">
                      <thead>
                        <tr className="bg-neutral-50/80">
                          <th className="px-3 py-2 text-left label-th w-28">Vehicle</th>
                          <th className="px-3 py-2 text-left label-th w-20">Task</th>
                          <th className="px-3 py-2 text-left label-th">Company</th>
                          <th className="hidden lg:table-cell px-3 py-2 text-left label-th">Job Scope</th>
                          <th className="px-3 py-2 text-left label-th">PIC</th>
                          <th className="hidden lg:table-cell px-3 py-2 text-left label-th">Pick Up By</th>
                          <th className="hidden lg:table-cell px-3 py-2 text-left label-th">Repl. Vehicle</th>
                          <th className="px-3 py-2 text-left label-th w-24">Status</th>
                          <th className="px-3 py-2 text-right label-th w-8">
                            <button onClick={() => setAddingSlot(addingSlot === sm.key ? null : sm.key)} className="rounded bg-charcoal text-white px-1.5 py-0.5 text-xs font-bold hover:bg-neutral-700" title="Add job">+</button>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {addingSlot === sm.key && (
                          <NewJobForm
                            date={date}
                            timeSlot={sm.key}
                            currentCount={jobs.length}
                            maxSlots={sm.maxSlots}
                            onClose={() => setAddingSlot(null)}
                            onCreated={() => queryClient.invalidateQueries({ queryKey: ['detailing'] })}
                          />
                        )}
                        {jobs.map((j) => {
                          const isExpanded = expandedId === j.id;
                          return (
                            <Fragment key={j.id}>
                              <tr
                                className={`cursor-pointer transition-colors ${
                                  TASK_ROW[s(j.taskStatus)] ?? (isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50')
                                }`}
                                onClick={() => setExpandedId(isExpanded ? null : j.id)}
                              >
                                <td className="px-3 py-2">
                                  <span className="flex items-center gap-1.5">
                                    <svg className={`h-3 w-3 text-neutral-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                                    <span className="text-sm font-semibold text-charcoal">{s(j.vehicleNumber) || '—'}</span>
                                  </span>
                                </td>
                                <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                                  <select
                                    value={s(j.taskStatus)}
                                    onChange={(e) => handleSave(j.id, 'taskStatus', e.target.value)}
                                    className={`h-9 sm:h-7 rounded-lg border border-neutral-200 px-1.5 text-xs font-semibold focus:border-charcoal focus:outline-none ${TASK_BADGE[s(j.taskStatus)] ?? 'bg-neutral-50 text-neutral-400'}`}
                                  >
                                    {TASK_OPTIONS.map((opt) => (
                                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                  </select>
                                </td>
                                <td className="px-3 py-2 text-neutral-600 max-w-[180px] truncate" title={s(j.company)}>{s(j.company) || '—'}</td>
                                <td className="hidden lg:table-cell px-3 py-2 text-sm text-neutral-600 max-w-[180px] truncate" title={s(j.jobScope)}>{s(j.jobScope) || '—'}</td>
                                <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                                  <PicCell value={s(j.jobPic)} />
                                </td>
                                <td className="hidden lg:table-cell px-3 py-2" onClick={(e) => e.stopPropagation()}>
                                  <PickupByCell value={s(j.pickUpBy)} runners={runners} jobId={j.id} onSave={handleSave} />
                                </td>
                                <td className="hidden lg:table-cell px-3 py-2">
                                  {s(j.replacementVehicle) ? (
                                    <div className="leading-tight">
                                      <span className="font-semibold text-charcoal">{s(j.replacementVehicle)}</span>
                                      {s(j.replacementVehicleModel) && <span className="block text-xs text-neutral-400 truncate max-w-[180px]" title={s(j.replacementVehicleModel)}>{s(j.replacementVehicleModel)}</span>}
                                      {s(j.rplVehLocation) && <span className="block text-xs text-neutral-500">{s(j.rplVehLocation)}</span>}
                                    </div>
                                  ) : (
                                    <a href={`/replacements?assign=${encodeURIComponent(s(j.vehicleNumber))}`} className="text-xs text-neutral-400 hover:text-charcoal transition-colors">
                                      + Assign
                                    </a>
                                  )}
                                </td>
                                <td className="px-3 py-2">
                                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[j.status] ?? 'bg-neutral-100 text-neutral-600'}`}>
                                    {STATUS_LABEL[j.status] ?? j.status.replace(/_/g, ' ')}
                                  </span>
                                </td>
                                <td className="px-3 py-2" />
                              </tr>

                              {/* ── Expanded detail row ── */}
                              {isExpanded && (
                                <tr>
                                  <td colSpan={9} className="p-0" onClick={(e) => e.stopPropagation()}>
                                    <div className="border-t border-b-2 border-neutral-200 bg-white px-6 py-5">
                                      {/* Header strip */}
                                      <div className="flex items-center gap-3 mb-5 pb-4 border-b border-neutral-100">
                                        <span className="text-sm font-bold text-charcoal">{s(j.vehicleNumber)}</span>
                                        <span className="text-xs text-neutral-500">{s(j.vehicleModel)}</span>
                                        <span className="text-xs text-neutral-400">|</span>
                                        <span className="text-xs text-neutral-500">{s(j.company)}</span>
                                        <div className="ml-auto flex items-center gap-2">
                                          {/* Reschedule: date + slot */}
                                          <div className="flex items-center gap-1 rounded-lg border border-neutral-200 bg-neutral-50 px-2 py-1">
                                            <svg className="h-3.5 w-3.5 text-neutral-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5" /></svg>
                                            <input
                                              type="date"
                                              defaultValue={date}
                                              onChange={(e) => { if (e.target.value && e.target.value !== date) handleSave(j.id, 'jobDate', e.target.value); }}
                                              className="h-6 border-none bg-transparent text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 rounded w-28"
                                              title="Move to another date"
                                            />
                                            <select
                                              defaultValue={sm.key}
                                              onChange={(e) => { if (e.target.value !== sm.key) handleSave(j.id, 'timeSlot', e.target.value); }}
                                              className="h-6 border-none bg-transparent text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 rounded"
                                              title="Move to another time slot"
                                            >
                                              {SLOT_META.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                                            </select>
                                          </div>
                                          {/* Status */}
                                          <select
                                            value={j.status}
                                            onChange={(e) => handleSave(j.id, 'status', e.target.value)}
                                            className={`h-9 sm:h-7 rounded-lg border border-neutral-200 px-2 text-xs font-semibold focus:border-charcoal focus:outline-none ${STATUS_BADGE[j.status] ?? ''}`}
                                          >
                                            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                          </select>
                                        </div>
                                      </div>

                                      {/* Two-column card layout */}
                                      <div className="grid gap-4 lg:grid-cols-2">
                                        {/* Left: Job Details */}
                                        <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                          <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                            <h4 className="text-xs font-bold text-charcoal">Job Details</h4>
                                          </div>
                                          <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                            <FieldRow label="Job Type"><EditCell value={s(j.jobType)} jobId={j.id} field="jobType" onSave={handleSave} /></FieldRow>
                                            <FieldRow label="Pitstop Order ID"><EditCell value={s(j.pitstopOrderId)} jobId={j.id} field="pitstopOrderId" onSave={handleSave} /></FieldRow>
                                            <FieldRow label="Username"><EditCell value={s(j.username)} jobId={j.id} field="username" onSave={handleSave} /></FieldRow>
                                            <FieldRow label="Contact"><EditCell value={s(j.contactNumber)} jobId={j.id} field="contactNumber" onSave={handleSave} /></FieldRow>
                                            <FieldRow label="Vehicle Model"><EditCell value={s(j.vehicleModel)} jobId={j.id} field="vehicleModel" onSave={handleSave} /></FieldRow>
                                            <FieldRow label="Job Time"><EditCell value={s(j.jobTime)} jobId={j.id} field="jobTime" onSave={handleSave} /></FieldRow>
                                            <div className="col-span-2">
                                              <FieldRow label="Address"><EditCell value={s(j.address)} jobId={j.id} field="address" onSave={handleSave} /></FieldRow>
                                            </div>
                                            <div className="col-span-2">
                                              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Job Scope</span>
                                              <div className="mt-0.5"><EditArea value={s(j.jobScope)} jobId={j.id} field="jobScope" onSave={handleSave} /></div>
                                            </div>
                                            <FieldRow label="Send To Workshop"><EditCell value={s(j.sendToWorkshop)} jobId={j.id} field="sendToWorkshop" onSave={handleSave} /></FieldRow>
                                            <FieldRow label="Pick Up By"><span className="text-xs text-neutral-700">{s(j.pickUpBy) || <span className="text-neutral-300">—</span>}</span></FieldRow>
                                            <FieldRow label="Return By"><EditCell value={s(j.retBy)} jobId={j.id} field="retBy" onSave={handleSave} /></FieldRow>
                                          </div>
                                        </div>

                                        {/* Right: Vehicle & Notes */}
                                        <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                          <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                            <h4 className="text-xs font-bold text-charcoal">Vehicle & Notes</h4>
                                          </div>
                                          <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                            <FieldRow label="Replacement Vehicle"><EditCell value={s(j.replacementVehicle)} jobId={j.id} field="replacementVehicle" onSave={handleSave} /></FieldRow>
                                            <FieldRow label="Repl. Model">
                                              <span className="flex items-center gap-2">
                                                <span className="text-xs text-neutral-700">{s(j.replacementVehicleModel) || <span className="text-neutral-300">—</span>}</span>
                                                <a href={`/replacements?assign=${encodeURIComponent(s(j.vehicleNumber))}`} className="inline-flex items-center gap-1 rounded-md bg-charcoal px-2 py-0.5 text-xs font-semibold text-white hover:bg-neutral-700 transition-colors whitespace-nowrap" title="Assign replacement for this vehicle">
                                                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" /></svg>
                                                  Assign
                                                </a>
                                              </span>
                                            </FieldRow>
                                            <FieldRow label="Back to Back"><EditCell value={s(j.backToBack)} jobId={j.id} field="backToBack" onSave={handleSave} /></FieldRow>
                                            <FieldRow label="Repl. Location"><span className="text-xs text-neutral-700">{s(j.rplVehLocation) || <span className="text-neutral-300">—</span>}</span></FieldRow>
                                            <FieldRow label="User Email"><EditCell value={s(j.userEmail)} jobId={j.id} field="userEmail" onSave={handleSave} /></FieldRow>
                                            <FieldRow label="Detail ID"><EditCell value={s(j.detailId)} jobId={j.id} field="detailId" onSave={handleSave} /></FieldRow>
                                            <div className="col-span-2">
                                              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Detail Link</span>
                                              <div className="mt-0.5">
                                                {s(j.detailLink) ? (
                                                  <a href={s(j.detailLink)} target="_blank" rel="noopener noreferrer" className="text-xs text-sky-600 underline hover:text-sky-800 break-all">{s(j.detailLink)}</a>
                                                ) : (
                                                  <span className="text-xs text-neutral-300">—</span>
                                                )}
                                              </div>
                                            </div>
                                            <div className="col-span-2">
                                              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Remarks</span>
                                              <div className="mt-0.5"><EditArea value={s(j.remarks)} jobId={j.id} field="remarks" onSave={handleSave} /></div>
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* ── BREAKDOWN JOBS SECTION ── */}
      <BreakdownJobsSection
        collapsed={!!collapsed['BREAKDOWNS']}
        onToggle={() => toggleCollapse('BREAKDOWNS')}
      />

      {/* ── CREATE JOB MODAL ── */}
      {showCreateModal && (
        <CreateJobModal
          date={date}
          pics={detail?.pics ?? []}
          initialSlot={createModalSlot}
          onClose={() => { setShowCreateModal(false); setCreateModalSlot(undefined); }}
          onCreated={() => { setShowCreateModal(false); setCreateModalSlot(undefined); queryClient.invalidateQueries({ queryKey: ['detailing'] }); }}
        />
      )}
    </div>
  );
}

// ── Create Job Modal ──────────────────────────────────────
function CreateJobModal({ date, pics: _pics, onClose, onCreated, initialSlot }: { date: string; pics: string[]; onClose: () => void; onCreated: () => void; initialSlot?: string }) {
  const currentUserName = useCurrentUserName();
  const [form, setForm] = useState<Record<string, string>>({ timeSlot: initialSlot || '0930', status: 'PENDING' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const backdropRef = useRef<HTMLDivElement>(null);

  // Auto-fill Job PIC once the current user's name is available.
  useEffect(() => {
    if (currentUserName && !form.jobPic) {
      setForm((f) => ({ ...f, jobPic: currentUserName }));
    }
  }, [currentUserName, form.jobPic]);

  const set = (key: string, val: string) => setForm((f) => ({ ...f, [key]: val }));
  const inputCls = "h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none";
  const labelCls = "label-th mb-1 block";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.vehicleNumber) { setError('Vehicle number required'); return; }
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/detailing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, ...form }),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Failed'); }
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-end sm:items-start justify-center bg-black/40 sm:pt-16 overflow-y-auto"
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
    >
      <div className="w-full max-w-2xl bg-white shadow-2xl animate-fade-in rounded-t-2xl sm:rounded-xl sm:mx-4 sm:mb-8 max-h-[90vh] overflow-y-auto">
        {/* Mobile bottom-sheet grabber */}
        <div className="sm:hidden flex justify-center pt-2 pb-1">
          <span className="block h-1 w-10 rounded-full bg-neutral-300" />
        </div>
        <div className="flex items-center justify-between border-b border-neutral-100 px-4 sm:px-6 py-3 sm:py-4 sticky top-0 bg-white z-10">
          <h2 className="text-base sm:text-lg font-semibold text-charcoal truncate pr-2">Add New Job — {new Date(date + 'T00:00:00').toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' })}</h2>
          <button onClick={onClose} aria-label="Close" className="h-9 w-9 shrink-0 flex items-center justify-center rounded-lg hover:bg-neutral-100 text-neutral-400">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-4 sm:px-6 py-4 sm:py-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div><label className={labelCls}>Time Slot</label><select value={form.timeSlot} onChange={(e) => set('timeSlot', e.target.value)} className={inputCls}>{SLOT_META.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></div>
            <div><label className={labelCls}>Job Type</label><input value={form.jobType || ''} onChange={(e) => set('jobType', e.target.value)} placeholder="e.g. Open Rental" className={inputCls} /></div>
            <div><label className={labelCls}>Job PIC</label><input value={form.jobPic || ''} readOnly className={`${inputCls} bg-neutral-50 text-neutral-600`} placeholder="Auto-assigned from login" /></div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className={labelCls}>Vehicle Number *</label><input value={form.vehicleNumber || ''} onChange={(e) => set('vehicleNumber', e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" className={inputCls} required /></div>
            <div><label className={labelCls}>Replacement Vehicle</label><input value={form.replacementVehicle || ''} onChange={(e) => set('replacementVehicle', e.target.value.toUpperCase())} placeholder="Optional" className={inputCls} /></div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div><label className={labelCls}>Company</label><input value={form.company || ''} onChange={(e) => set('company', e.target.value)} className={inputCls} /></div>
            <div><label className={labelCls}>Username (Driver)</label><input value={form.username || ''} onChange={(e) => set('username', e.target.value)} className={inputCls} /></div>
            <div><label className={labelCls}>Contact Number</label><input value={form.contactNumber || ''} onChange={(e) => set('contactNumber', e.target.value)} className={inputCls} /></div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div><label className={labelCls}>Vehicle Model</label><input value={form.vehicleModel || ''} onChange={(e) => set('vehicleModel', e.target.value)} className={inputCls} /></div>
            <div><label className={labelCls}>Replacement Model</label><input value={form.replacementVehicleModel || ''} onChange={(e) => set('replacementVehicleModel', e.target.value)} className={inputCls} /></div>
            <div><label className={labelCls}>Back-To-Back</label><input value={form.backToBack || ''} onChange={(e) => set('backToBack', e.target.value)} className={inputCls} /></div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className={labelCls}>Job Time</label><input value={form.jobTime || ''} onChange={(e) => set('jobTime', e.target.value)} placeholder="e.g. 0930hrs" className={inputCls} /></div>
            <div><label className={labelCls}>Address</label><input value={form.address || ''} onChange={(e) => set('address', e.target.value)} className={inputCls} /></div>
          </div>

          <div><label className={labelCls}>Job Scope</label><textarea value={form.jobScope || ''} onChange={(e) => set('jobScope', e.target.value)} rows={2} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-xs focus:border-charcoal focus:outline-none resize-y" /></div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div><label className={labelCls}>Send to Workshop</label><input value={form.sendToWorkshop || ''} onChange={(e) => set('sendToWorkshop', e.target.value)} className={inputCls} /></div>
            <div><label className={labelCls}>Pick Up By</label><input value={form.pickUpBy || ''} onChange={(e) => set('pickUpBy', e.target.value)} className={inputCls} /></div>
            <div><label className={labelCls}>Return By</label><input value={form.retBy || ''} onChange={(e) => set('retBy', e.target.value)} className={inputCls} /></div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div><label className={labelCls}>Rpl Veh Location</label><input value={form.rplVehLocation || ''} onChange={(e) => set('rplVehLocation', e.target.value)} className={inputCls} /></div>
            <div><label className={labelCls}>User Email</label><input value={form.userEmail || ''} onChange={(e) => set('userEmail', e.target.value)} type="email" className={inputCls} /></div>
            <div><label className={labelCls}>Pitstop Order ID</label><input value={form.pitstopOrderId || ''} onChange={(e) => set('pitstopOrderId', e.target.value)} className={inputCls} /></div>
          </div>

          <div><label className={labelCls}>Remarks</label><textarea value={form.remarks || ''} onChange={(e) => set('remarks', e.target.value)} rows={2} className="w-full rounded-lg border border-neutral-200 px-3 py-2 text-xs focus:border-charcoal focus:outline-none resize-y" /></div>

          <div className="w-48"><label className={labelCls}>Status</label><select value={form.status} onChange={(e) => set('status', e.target.value)} className={inputCls}>{STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>

          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}

          <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={submitting} loading={submitting}>{submitting ? 'Creating...' : 'Create Job'}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Breakdown Jobs Section ──────────────────────────────────
interface BreakdownRow {
  id: string;
  status: string;
  severity: string;
  summary: string;
  location: string | null;
  towRequired: boolean;
  workshopName: string | null;
  reportedAt: string;
  urgency: string | null;
  recoveryStatus: string | null;
  customerName: string | null;
  customerPhone: string | null;
  towVendor: string | null;
  claimType: string | null;
  assignedCce: string | null;
  minutesSinceReport: number;
  vehicle: { vehicleNumber: string; model: string; cceOwner: string | null } | null;
  reportedByUser: { fullName: string } | null;
  assignedToUser: { fullName: string } | null;
}

function BreakdownJobsSection({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { data, isLoading } = useQuery<{ success: boolean; data: BreakdownRow[] }>({
    queryKey: ['breakdowns-open'],
    queryFn: async () => {
      const res = await fetch('/api/breakdowns?status=OPEN');
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    refetchInterval: 30_000,
  });

  const rows = data?.data ?? [];

  function fmtTime(iso: string): string {
    try { return new Date(iso).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch { return iso; }
  }

  function urgencyTone(u: string | null, sev: string): string {
    if (u === 'URGENT' || sev === 'CRITICAL') return 'bg-red-100 text-red-700';
    if (sev === 'HIGH') return 'bg-amber-100 text-amber-700';
    return 'bg-neutral-100 text-neutral-600';
  }

  return (
    <div>
      <button
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-controls="breakdown-jobs-panel"
        className={`flex w-full items-center justify-between gap-3 rounded-t-xl bg-charcoal px-4 py-2.5 text-white ${collapsed ? 'rounded-b-xl' : ''}`}
      >
        <div className="flex items-center gap-3">
          <svg className={`h-4 w-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <h2 className="text-sm font-bold tracking-wide">Breakdown Jobs</h2>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${rows.length > 0 ? 'bg-red-500 text-white' : 'bg-white/20'}`}>
          {isLoading ? '…' : rows.length}
        </span>
      </button>

      {!collapsed && (
        <div id="breakdown-jobs-panel" className="rounded-b-xl border border-t-0 border-neutral-200 bg-white">
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-charcoal border-t-transparent" />
            </div>
          ) : rows.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-neutral-400 italic">No open breakdowns</div>
          ) : (
            <>
              {/* Mobile card view */}
              <div className="md:hidden divide-y divide-neutral-100">
                {rows.map((b) => (
                  <div key={b.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-charcoal text-sm">{b.vehicle?.vehicleNumber || '—'}</p>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${urgencyTone(b.urgency, b.severity)}`}>
                            {b.urgency || b.severity}
                          </span>
                          {b.towRequired && (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">Tow</span>
                          )}
                        </div>
                        {b.vehicle?.model && (
                          <p className="text-xs text-neutral-500 mt-0.5 truncate">{b.vehicle.model}</p>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] text-neutral-400 whitespace-nowrap">
                        {b.minutesSinceReport}m
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-neutral-700 line-clamp-2">{b.summary}</p>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-500">
                      {b.customerName && <span>{b.customerName}</span>}
                      {b.customerPhone && <span className="font-mono">{b.customerPhone}</span>}
                      {b.location && <span className="truncate">{b.location}</span>}
                      {b.workshopName && <span>WS: {b.workshopName}</span>}
                      {(b.assignedCce || b.vehicle?.cceOwner) && <span>CCE: {b.assignedCce || b.vehicle?.cceOwner}</span>}
                      {b.assignedToUser?.fullName && <span>Assigned: {b.assignedToUser.fullName}</span>}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table view (md+): progressively reveal columns */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-neutral-50/80">
                      <th className="px-3 py-2 text-left label-th">Vehicle</th>
                      <th className="hidden lg:table-cell px-3 py-2 text-left label-th">Model</th>
                      <th className="px-3 py-2 text-left label-th">Urgency</th>
                      <th className="px-3 py-2 text-left label-th">Customer</th>
                      <th className="hidden lg:table-cell px-3 py-2 text-left label-th">Phone</th>
                      <th className="hidden lg:table-cell px-3 py-2 text-left label-th">Location</th>
                      <th className="px-3 py-2 text-left label-th">Reported</th>
                      <th className="px-3 py-2 text-left label-th">Summary</th>
                      <th className="hidden lg:table-cell px-3 py-2 text-left label-th">Workshop</th>
                      <th className="px-3 py-2 text-left label-th">Tow</th>
                      <th className="hidden lg:table-cell px-3 py-2 text-left label-th">CCE</th>
                      <th className="hidden lg:table-cell px-3 py-2 text-left label-th">Assigned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {rows.map((b) => (
                      <tr key={b.id} className="hover:bg-neutral-50/50 transition-colors">
                        <td className="px-3 py-2 font-semibold text-charcoal">{b.vehicle?.vehicleNumber || '—'}</td>
                        <td className="hidden lg:table-cell px-3 py-2 text-neutral-600 max-w-[160px] truncate" title={b.vehicle?.model || ''}>{b.vehicle?.model || '—'}</td>
                        <td className="px-3 py-2">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${urgencyTone(b.urgency, b.severity)}`}>
                            {b.urgency || b.severity}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-neutral-600 max-w-[160px] truncate" title={b.customerName || ''}>{b.customerName || '—'}</td>
                        <td className="hidden lg:table-cell px-3 py-2 font-mono text-neutral-600">{b.customerPhone || '—'}</td>
                        <td className="hidden lg:table-cell px-3 py-2 text-neutral-600 max-w-[160px] truncate" title={b.location || ''}>{b.location || '—'}</td>
                        <td className="px-3 py-2 text-neutral-500 whitespace-nowrap">
                          {fmtTime(b.reportedAt)}
                          <span className="ml-1 text-neutral-400">({b.minutesSinceReport}m)</span>
                        </td>
                        <td className="px-3 py-2 text-neutral-700 max-w-[260px] truncate" title={b.summary}>{b.summary}</td>
                        <td className="hidden lg:table-cell px-3 py-2 text-neutral-600 max-w-[140px] truncate" title={b.workshopName || ''}>{b.workshopName || '—'}</td>
                        <td className="px-3 py-2">
                          {b.towRequired ? (
                            <span className="inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Yes</span>
                          ) : '—'}
                          {b.towVendor && <span className="ml-1 text-neutral-500">{b.towVendor}</span>}
                        </td>
                        <td className="hidden lg:table-cell px-3 py-2 text-neutral-600">{b.assignedCce || b.vehicle?.cceOwner || '—'}</td>
                        <td className="hidden lg:table-cell px-3 py-2 text-neutral-600">{b.assignedToUser?.fullName || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
