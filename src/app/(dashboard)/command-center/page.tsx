'use client';

import { useState, useCallback, useRef, useEffect, Fragment } from 'react';
import { toast } from '@/components/ui/Toast';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import CapacityBar from '@/components/command-center/CapacityBar';
import NeedsYouStrip, {
  type NeedsYouCategory,
  jobMatchesNeedsYou,
} from '@/components/command-center/NeedsYouStrip';
import BacklogRail from '@/components/command-center/BacklogRail';
import SlaBreachBanner from '@/components/dashboard/SlaBreachBanner';
import EditCell from '@/components/command-center/EditCell';
import EditArea from '@/components/command-center/EditArea';
import EditSelect from '@/components/command-center/EditSelect';
import PromoteModal from '@/components/command-center/PromoteModal';
import KanbanBoard from '@/components/command-center/KanbanBoard';
import JobExpandModal, { type JobExpandData } from '@/components/command-center/JobExpandModal';
import SendToRunnerModal from '@/components/command-center/SendToRunnerModal';
import RunnerTimeline from '@/components/command-center/RunnerTimeline';
import RunnerRevokeModal from '@/components/command-center/RunnerRevokeModal';
import { useFreshRegistry, glowClass } from '@/hooks/useFreshJobs';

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
  activeRunnerCount?: number;
  latestJobRef?: string | null;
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
  { key: 'RETURNS', label: 'Rental' },
  { key: 'WAITLIST', label: 'Wait List' },
  { key: 'BREAKDOWN', label: 'Breakdown' },
];

const TIMED_SLOT_META: { key: string; label: string; maxSlots?: number }[] = [
  { key: '0930', label: '0930 - 1000', maxSlots: 9 },
  { key: '1130', label: '1130 - 1200', maxSlots: 9 },
  { key: '1330', label: '1330 - 1400', maxSlots: 7 },
];

const STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'COMPLETED', label: 'Completed' },
];

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
};

const STATUS_BADGE: Record<string, string> = {
  PENDING: 'bg-neutral-100 text-neutral-600',
  IN_PROGRESS: 'bg-amber-100 text-amber-700',
  COMPLETED: 'bg-emerald-100 text-emerald-700',
};

/** Map legacy command-center status keys to semantic StatusBadge tones. */
const STATUS_TONE: Record<string, 'neutral' | 'warning' | 'success'> = {
  PENDING: 'neutral',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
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
// EditCell and EditArea are now in src/components/command-center/{EditCell,EditArea}.tsx.

function PickupByCell({ value, runners, jobId, onSave }: { value: string; runners: string[]; jobId: string; onSave: (id: string, key: string, val: string) => void }) {
  const [editing, setEditing] = useState(false);
  const options = Array.from(new Set([...runners, value].filter(Boolean)));

  if (!editing) {
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setEditing(true); }}
        className="interactive inline-block min-w-[1.5rem] -mx-1 rounded px-1 text-left text-xs text-neutral-600 hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200"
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
interface WaitlistJob {
  id: string;
  jobDate: string;
  jobPic: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  replacementVehicle: string | null;
  company: string | null;
  jobScope: string | null;
  status: string;
  taskStatus: string;
}

export default function CommandCenterPage() {
  const queryClient = useQueryClient();
  const getFresh = useFreshRegistry();
  const [promoteJob, setPromoteJob] = useState<WaitlistJob | null>(null);
  const [sendTarget, setSendTarget] = useState<{ job: DetailingJob; timeSlot: string } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<{ job: DetailingJob; timeSlot: string; mode: 'REASSIGN' | 'CANCEL' } | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [expandedKanbanJob, setExpandedKanbanJob] = useState<JobExpandData | null>(null);
  const [view, setView] = useState<'table' | 'kanban'>(() => {
    if (typeof window === 'undefined') return 'table';
    return (localStorage.getItem('cc-view') as 'table' | 'kanban') || 'table';
  });
  const setViewPersist = (v: 'table' | 'kanban') => {
    setView(v);
    try { localStorage.setItem('cc-view', v); } catch {}
  };
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [picFilter, setPicFilter] = useState('');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addingSlot, setAddingSlot] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createModalSlot, setCreateModalSlot] = useState<string | undefined>(undefined);
  const [needsYouFilter, setNeedsYouFilter] = useState<NeedsYouCategory | null>(null);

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
    refetchInterval: 15_000,
    staleTime: 5_000,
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

  // Wait List — date-less; holds rows across days until promoted.
  const { data: waitlistData } = useQuery<{ success: boolean; data: WaitlistJob[] }>({
    queryKey: ['detailing-waitlist'],
    queryFn: async () => {
      const res = await fetch('/api/detailing/waitlist');
      return res.json();
    },
    refetchInterval: 60_000,
    staleTime: 10_000,
  });

  // Open breakdown count — surfaced in KPI strip.
  const { data: breakdownsData } = useQuery<{ success: boolean; data: unknown[] }>({
    queryKey: ['breakdowns-open'],
    queryFn: async () => {
      const res = await fetch('/api/breakdowns?status=OPEN');
      return res.json();
    },
    refetchInterval: 30_000,
    staleTime: 10_000,
  });
  const waitlistCount = waitlistData?.data?.length ?? 0;
  const breakdownCount = breakdownsData?.data?.length ?? 0;

  // Tomorrow's slot occupancy — used by PromoteModal for capacity display.
  const tomorrowIso = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  })();
  const { data: tomorrowDetail } = useQuery<DetailingResponse>({
    queryKey: ['detailing', tomorrowIso, '', ''],
    queryFn: async () => {
      const res = await fetch(`/api/detailing?date=${tomorrowIso}`);
      return res.json();
    },
    staleTime: 30_000,
  });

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
    <div className="page-container-fluid space-y-3 animate-fade-in">
      {/* ── SLA BREACH BANNER — only renders when breaches/warnings exist ── */}
      <SlaBreachBanner />

      {/* ── HEADER BAR — Goldbell Classic: dark band + gold 3px underline ── */}
      <div className="overflow-hidden rounded-md border-b-[3px] border-[var(--color-gb-gold)] bg-[var(--color-gb-dark)] px-4 sm:px-5 py-4 text-white space-y-3">
        {/* Mobile row 1 (<sm): Title + date nav. Desktop (md+): full row with Add Job */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-auto flex items-center gap-3">
            <span className="font-display flex h-8 w-8 items-center justify-center rounded-sm bg-[var(--color-gb-gold)] text-xs font-black text-black">GB</span>
            <div>
              <p className="text-xs uppercase tracking-eyebrow text-[var(--color-gb-gold)]">Goldbell · Fleet Ops</p>
              <h1 className="font-display text-xl font-extrabold tracking-tight">Detailing Planner</h1>
            </div>
          </div>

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

          {/* View toggle */}
          <div className="hidden sm:inline-flex rounded-lg bg-white/10 p-0.5" role="tablist" aria-label="View">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'table'}
              onClick={() => setViewPersist('table')}
              className={`interactive inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
                view === 'table' ? 'bg-white text-charcoal' : 'text-white/70 hover:text-white'
              }`}
              title="Table view"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
              </svg>
              Table
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'kanban'}
              onClick={() => setViewPersist('kanban')}
              className={`interactive inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold ${
                view === 'kanban' ? 'bg-white text-charcoal' : 'text-white/70 hover:text-white'
              }`}
              title="Kanban view"
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v7h-4z" />
              </svg>
              Kanban
            </button>
          </div>

          {/* Add Job — visible on md+ only; mobile shows it in row 2 */}
          <button
            onClick={() => { setCreateModalSlot(undefined); setShowCreateModal(true); }}
            className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--color-gb-gold)] px-3 text-xs font-semibold text-black hover:bg-[var(--color-gb-gold-deep)] transition-colors"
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
            className="sm:hidden ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--color-gb-gold)] px-3 text-xs font-semibold text-black hover:bg-[var(--color-gb-gold-deep)] transition-colors"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
            Add Job
          </button>
        </div>
      </div>

      {/* ── SUMMARY STRIP ── */}
      {summary && (
        <>
          {/* Narrow viewports (<md): responsive grid that expands from 2-up
              on phones to 3-up on sm. KpiCard labels already truncate, so
              cells flex without the "Waitlist" label clipping. md+ uses
              the horizontal rail below. */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 md:hidden">
            <KpiCard label="Total Jobs" value={summary.total} />
            <KpiCard label="PICs" value={summary.picCount} />
            <KpiCard label="Ready" value={`${completionPct}%`} accent className="col-span-2 sm:col-span-1" />
            {detail && TIMED_SLOT_META.map((sm) => {
              const count = (detail.slots[sm.key] ?? []).length;
              return <KpiCard key={sm.key} label={sm.label} value={count} />;
            })}
            <KpiCard label="Waitlist" value={waitlistCount} />
            <KpiCard label="Breakdown" value={breakdownCount} />
            {mutation.isPending && <span className="col-span-2 sm:col-span-3 text-center text-xs text-[var(--color-gb-ink-soft)] animate-pulse">Saving…</span>}
          </div>

          {/* md+: wrap onto multiple rows so dispatchers see every KPI without horizontal scroll */}
          <div className="hidden md:block">
            <div className="flex flex-wrap gap-2 pb-1">
              <KpiCard label="Total Jobs" value={summary.total} size="lg" />
              <KpiCard label="PICs" value={summary.picCount} size="lg" />
              <KpiCard label="Ready" value={`${completionPct}%`} accent size="lg" />
              {detail && TIMED_SLOT_META.map((sm) => {
                const count = (detail.slots[sm.key] ?? []).length;
                return <KpiCard key={sm.key} label={sm.label} value={count} size="lg" />;
              })}
              <KpiCard label="Wait List" value={waitlistCount} size="lg" />
              <KpiCard label="Breakdown" value={breakdownCount} size="lg" />
              {mutation.isPending && <span className="self-center text-xs text-[var(--color-gb-ink-soft)] animate-pulse">Saving…</span>}
            </div>
          </div>
        </>
      )}

      {/* ── NEEDS YOU ALERT STRIP ── */}
      {detail && (
        <NeedsYouStrip
          slots={detail.slots}
          activeFilter={needsYouFilter}
          onFilter={setNeedsYouFilter}
        />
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
            <ErrorInlineAlert
              tone="danger"
              message="Couldn’t load detailing data."
              action={
                <button
                  type="button"
                  onClick={() => refetch()}
                  disabled={isFetching}
                  className="font-semibold underline underline-offset-2 hover:opacity-80 disabled:opacity-60"
                >
                  {isFetching ? 'Retrying…' : 'Retry'}
                </button>
              }
            />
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

      {/* ── KANBAN VIEW ── */}
      {view === 'kanban' && detail && (
        <KanbanBoard
          columns={[
            ...TIMED_SLOT_META.map((sm) => ({
              key: sm.key,
              label: sm.label,
              tone: 'slot' as const,
              dropKey: sm.key,
              draggable: true,
              maxSlots: sm.maxSlots,
              jobs: (detail.slots[sm.key] ?? []).map((j) => ({
                id: j.id,
                vehicleNumber: j.vehicleNumber,
                company: j.company,
                jobScope: j.jobScope,
                jobPic: j.jobPic,
                status: j.status,
                taskStatus: j.taskStatus,
                replacementVehicle: j.replacementVehicle,
              })),
            })),
            {
              key: 'WAITLIST',
              label: 'Wait List',
              tone: 'waitlist' as const,
              dropKey: 'WAITLIST',
              draggable: true,
              jobs: (waitlistData?.data ?? []).map((w) => ({
                id: w.id,
                vehicleNumber: w.vehicleNumber,
                company: w.company,
                jobScope: w.jobScope,
                jobPic: w.jobPic,
                status: w.status,
                replacementVehicle: w.replacementVehicle,
              })),
            },
            {
              key: 'RETURNS',
              label: 'Rental',
              tone: 'neutral' as const,
              dropKey: 'RETURNS',
              draggable: true,
              jobs: (detail.slots.RETURNS ?? []).map((j) => ({
                id: j.id,
                vehicleNumber: j.vehicleNumber,
                company: j.company,
                jobScope: j.jobScope,
                jobPic: j.jobPic,
                status: j.status,
                replacementVehicle: j.replacementVehicle,
              })),
            },
            {
              key: 'BREAKDOWN',
              label: 'Breakdown',
              tone: 'breakdown' as const,
              draggable: false,
              jobs: ((breakdownsData?.data ?? []) as Array<{
                id: string;
                summary?: string | null;
                urgency?: string | null;
                severity?: string;
                assignedCce?: string | null;
                vehicle?: { vehicleNumber?: string | null; cceOwner?: string | null } | null;
              }>).map((b) => ({
                id: b.id,
                vehicleNumber: b.vehicle?.vehicleNumber ?? null,
                company: null,
                jobScope: b.summary ?? null,
                jobPic: b.assignedCce ?? b.vehicle?.cceOwner ?? null,
                status: b.urgency || b.severity || 'OPEN',
              })),
            },
          ]}
          onCardClick={(id) => {
            // Find job across all detailing sources; breakdown cards open in table.
            const timedJob = TIMED_SLOT_META
              .flatMap((sm) => detail.slots[sm.key] ?? [])
              .find((j) => j.id === id);
            const returnsJob = (detail.slots.RETURNS ?? []).find((j) => j.id === id);
            const waitlist = (waitlistData?.data ?? []).find((w) => w.id === id);
            const source = timedJob ?? returnsJob;
            if (source) {
              const slotLabel = TIMED_SLOT_META.find((m) => source && (detail.slots[m.key] ?? []).includes(source))?.label
                ?? (returnsJob ? 'Rental' : null);
              setExpandedKanbanJob({
                id: source.id,
                vehicleNumber: source.vehicleNumber,
                vehicleModel: source.vehicleModel,
                company: source.company,
                jobScope: source.jobScope,
                jobPic: source.jobPic,
                status: source.status,
                taskStatus: source.taskStatus,
                replacementVehicle: source.replacementVehicle,
                replacementVehicleModel: source.replacementVehicleModel,
                rplVehLocation: source.rplVehLocation,
                pickUpBy: source.pickUpBy,
                retBy: source.retBy,
                remarks: source.remarks,
                contactNumber: source.contactNumber,
                username: source.username,
                address: source.address,
                sendToWorkshop: source.sendToWorkshop,
                jobTime: source.jobTime,
                timeSlotLabel: slotLabel,
              });
            } else if (waitlist) {
              setExpandedKanbanJob({
                id: waitlist.id,
                vehicleNumber: waitlist.vehicleNumber,
                vehicleModel: waitlist.vehicleModel,
                company: waitlist.company,
                jobScope: waitlist.jobScope,
                jobPic: waitlist.jobPic,
                status: waitlist.status,
                taskStatus: waitlist.taskStatus,
                replacementVehicle: waitlist.replacementVehicle,
                timeSlotLabel: 'Wait List',
              });
            } else {
              // Breakdown — fall back to table expand
              setExpandedId(id);
              setViewPersist('table');
            }
          }}
          onMove={async ({ jobId, sourceKey, targetKey }) => {
            if (sourceKey === targetKey) return;
            try {
              const body: Record<string, unknown> = { id: jobId, timeSlot: targetKey };
              // Timed slots + Returns are today-scoped in the UI — pin jobDate so
              // moved cards land on today's board, not their original date.
              if (targetKey === '0930' || targetKey === '1130' || targetKey === '1330' || targetKey === 'RETURNS') {
                body.jobDate = new Date().toISOString().slice(0, 10);
              }
              const res = await fetch('/api/detailing', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
              });
              const json = await res.json();
              if (!res.ok || !json.success) throw new Error(json.error || 'Move failed');
              toast.success(`Moved to ${targetKey === 'WAITLIST' ? 'Wait List' : targetKey === 'RETURNS' ? 'Rental' : targetKey}`);
              queryClient.invalidateQueries({ queryKey: ['detailing'] });
              queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Move failed');
            }
          }}
        />
      )}

      {expandedKanbanJob && (
        <JobExpandModal
          job={expandedKanbanJob}
          onClose={() => setExpandedKanbanJob(null)}
          onEdit={(id) => {
            setExpandedKanbanJob(null);
            setExpandedId(id);
            setViewPersist('table');
          }}
        />
      )}

      {/* ── TABLE / LIST VIEW ── */}
      {view === 'table' && TIMED_SLOT_META.map((sm) => {
        const jobs = detail?.slots[sm.key] ?? [];
        const isCollapsed = !!collapsed[sm.key];

        return (
          <div key={sm.key}>
            {/* Section header — dark bg, white text, collapsible */}
            <button
              onClick={() => toggleCollapse(sm.key)}
              aria-expanded={!collapsed[sm.key]}
              aria-controls={`slot-panel-${sm.key}`}
              className={`flex w-full items-center justify-between gap-3 rounded-t-md bg-[var(--color-gb-dark)] px-4 py-2.5 text-white border-b-[3px] border-[var(--color-gb-gold)] ${isCollapsed ? 'rounded-b-md' : ''}`}
            >
              <div className="flex items-center gap-3">
                <svg className={`h-4 w-4 transition-transform ${isCollapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                </svg>
                <span className="font-mono text-xs font-bold uppercase tracking-eyebrow text-[var(--color-gb-gold)]">
                  {String(TIMED_SLOT_META.findIndex((x) => x.key === sm.key) + 1).padStart(2, '0')}
                </span>
                <h2 className="font-display text-sm font-extrabold tracking-tight">{sm.label}</h2>
              </div>
              <CapacityBar count={jobs.length} max={sm.maxSlots} />
            </button>

            {!isCollapsed && (
              <div id={`slot-panel-${sm.key}`}>
                {!detail && isLoading ? (
                  <div className="border border-t-0 border-neutral-200 rounded-b-xl bg-white px-4 py-3 space-y-2">
                    <div className="skeleton h-4 w-3/4" />
                    <div className="skeleton h-4 w-1/2" />
                  </div>
                ) : !detail && isError ? (
                  <div className="border border-t-0 border-neutral-200 rounded-b-xl bg-white px-4 py-4 text-center text-sm text-neutral-500">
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
                  <div className="border border-t-0 border-neutral-200 rounded-b-xl overflow-x-auto bg-white">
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
                        const isMatch = !needsYouFilter || jobMatchesNeedsYou(j, sm.key, needsYouFilter);
                        const freshCls = glowClass(getFresh('detailing', j.id));
                        return (
                          <div key={j.id} className={freshCls}>
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : j.id)}
                              aria-expanded={isExpanded}
                              className={`w-full text-left px-4 py-3 transition-colors ${
                                needsYouFilter && !isMatch ? 'opacity-30' : ''
                              } ${
                                needsYouFilter && isMatch ? 'bg-red-50/40' : ''
                              } ${TASK_ROW[s(j.taskStatus)] ?? 'hover:bg-neutral-50/50'}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className="font-bold text-charcoal text-sm">{s(j.vehicleNumber) || '—'}</p>
                                    {s(j.taskStatus) && (
                                      <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${TASK_BADGE[s(j.taskStatus)] ?? 'bg-neutral-100 text-neutral-500'}`}>
                                        {s(j.taskStatus) === 'DONE' ? 'Done' : 'To Do'}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-neutral-500 mt-0.5 truncate">
                                    {s(j.company) || '—'}
                                    {s(j.jobPic) && <span className="text-neutral-400"> · PIC {s(j.jobPic)}</span>}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <StatusBadge tone={STATUS_TONE[j.status] ?? 'neutral'} size="sm">
                                    {STATUS_LABEL[j.status] ?? j.status.replace(/_/g, ' ')}
                                  </StatusBadge>
                                  <svg className={`h-4 w-4 text-neutral-400 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                                </div>
                              </div>
                              {(s(j.pickUpBy) || s(j.replacementVehicle)) && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                                  {s(j.pickUpBy) && (
                                    <span className="inline-block rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
                                      Pickup: {s(j.pickUpBy)}
                                    </span>
                                  )}
                                  {s(j.replacementVehicle) && (
                                    <span className="inline-block rounded-full border border-sky-100 bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">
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
                                    <div className="flex items-center gap-1.5">
                                      <PickupByCell value={s(j.pickUpBy)} runners={runners} jobId={j.id} onSave={handleSave} />
                                      <button
                                        type="button"
                                        onClick={(e) => { e.stopPropagation(); setSendTarget({ job: j, timeSlot: sm.key }); }}
                                        disabled={!s(j.jobPic)}
                                        title={s(j.jobPic) ? 'Send runner link via WhatsApp' : 'Assign a PIC before sending'}
                                        aria-label={`Send runner link for ${s(j.vehicleNumber) || 'job'} (${sm.label})`}
                                        className="interactive inline-flex h-7 shrink-0 items-center rounded-md bg-[var(--color-primary)] px-2 text-[10px] font-extrabold uppercase tracking-label text-black hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-40"
                                      >
                                        Send
                                      </button>
                                    </div>
                                  </FieldRow>
                                  <FieldRow label="Replacement">
                                    {s(j.replacementVehicle) ? (
                                      <span className="text-xs font-semibold text-charcoal">{s(j.replacementVehicle)}</span>
                                    ) : (
                                      <a
                                        href={`/replacements?assign=${encodeURIComponent(s(j.vehicleNumber))}`}
                                        className="interactive inline-flex h-6 items-center gap-1 rounded-md bg-[var(--color-primary)] px-2 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
                                        title="Assign replacement vehicle"
                                        aria-label={`Assign replacement vehicle for ${s(j.vehicleNumber) || 'job'}`}
                                      >
                                        <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                        </svg>
                                        Assign
                                      </a>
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
                                  <div className="col-span-2">
                                    <FieldRow label="Runner Progress">
                                      <RunnerTimeline jobId={j.id} />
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
                          <th className="label-th w-28 px-3 py-3 text-left">Vehicle</th>
                          <th className="label-th w-20 px-3 py-3 text-left">Task</th>
                          <th className="label-th px-3 py-3 text-left">Company</th>
                          <th className="label-th hidden px-3 py-3 text-left lg:table-cell">Job Scope</th>
                          <th className="label-th px-3 py-3 text-left">PIC</th>
                          <th className="label-th hidden px-3 py-3 text-left lg:table-cell">Pick Up By</th>
                          <th className="label-th hidden px-3 py-3 text-left lg:table-cell">Repl. Vehicle</th>
                          <th className="label-th w-24 px-3 py-3 text-left">Status</th>
                          <th className="label-th w-8 px-3 py-3 text-right">
                            <button onClick={() => setAddingSlot(addingSlot === sm.key ? null : sm.key)} className="rounded bg-charcoal px-1.5 py-0.5 text-xs font-bold text-white hover:bg-neutral-700" title="Add job" aria-label={`Add job to ${sm.label}`}>+</button>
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
                          const isMatch = !needsYouFilter || jobMatchesNeedsYou(j, sm.key, needsYouFilter);
                          const freshCls = glowClass(getFresh('detailing', j.id));
                          return (
                            <Fragment key={j.id}>
                              <tr
                                className={`cursor-pointer transition-colors ${freshCls} ${
                                  needsYouFilter && !isMatch ? 'opacity-30' : ''
                                } ${
                                  needsYouFilter && isMatch ? 'bg-red-50/40' : ''
                                } ${TASK_ROW[s(j.taskStatus)] ?? (isExpanded ? 'bg-amber-50/40' : 'hover:bg-neutral-50/50')}`}
                                onClick={() => setExpandedId(isExpanded ? null : j.id)}
                              >
                                <td className="px-3 py-2.5">
                                  <span className="flex items-center gap-1.5">
                                    <svg className={`h-3 w-3 text-neutral-400 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                                    <span className="text-sm font-semibold text-charcoal">{s(j.vehicleNumber) || '—'}</span>
                                  </span>
                                </td>
                                <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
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
                                <td className="max-w-[180px] px-3 py-2.5 text-neutral-600" title={s(j.company)} onClick={(e) => e.stopPropagation()}>
                                  <EditCell value={s(j.company)} jobId={j.id} field="company" onSave={handleSave} />
                                </td>
                                <td className="hidden max-w-[180px] truncate px-3 py-2.5 text-sm text-neutral-600 lg:table-cell" title={s(j.jobScope)}>{s(j.jobScope) || '—'}</td>
                                <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                                  <PicCell value={s(j.jobPic)} />
                                </td>
                                <td className="hidden px-3 py-2.5 lg:table-cell" onClick={(e) => e.stopPropagation()}>
                                  <PickupByCell value={s(j.pickUpBy)} runners={runners} jobId={j.id} onSave={handleSave} />
                                </td>
                                <td className="hidden px-3 py-2.5 lg:table-cell" onClick={(e) => e.stopPropagation()}>
                                  <div className="flex items-start gap-2">
                                    <div className="min-w-0 flex-1 leading-tight">
                                      {s(j.replacementVehicle) ? (
                                        <>
                                          <span className="font-semibold text-charcoal">{s(j.replacementVehicle)}</span>
                                          {s(j.replacementVehicleModel) && (
                                            <span className="block max-w-[180px] truncate text-xs text-neutral-400" title={s(j.replacementVehicleModel)}>
                                              {s(j.replacementVehicleModel)}
                                            </span>
                                          )}
                                          {s(j.rplVehLocation) && (
                                            <span className="block text-xs text-neutral-500">{s(j.rplVehLocation)}</span>
                                          )}
                                        </>
                                      ) : (
                                        <span className="text-neutral-300">—</span>
                                      )}
                                    </div>
                                    <a
                                      href={`/replacements?assign=${encodeURIComponent(s(j.vehicleNumber))}`}
                                      className="interactive inline-flex h-6 shrink-0 items-center gap-1 rounded-md bg-[var(--color-primary)] px-2 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
                                      title="Assign replacement vehicle"
                                      aria-label={`Assign replacement vehicle for ${s(j.vehicleNumber) || 'job'}`}
                                    >
                                      <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                      </svg>
                                      Assign
                                    </a>
                                  </div>
                                </td>
                                <td className="px-3 py-2.5">
                                  <StatusBadge tone={STATUS_TONE[j.status] ?? 'neutral'} size="sm">
                                    {STATUS_LABEL[j.status] ?? j.status.replace(/_/g, ' ')}
                                  </StatusBadge>
                                </td>
                                <td className="px-3 py-2.5" />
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
                                            <FieldRow label="Pick Up By">
                                              <div className="flex items-center gap-2">
                                                <span className="text-xs text-neutral-700">{s(j.pickUpBy) || <span className="text-neutral-300">—</span>}</span>
                                                <button
                                                  type="button"
                                                  onClick={(e) => { e.stopPropagation(); setSendTarget({ job: j, timeSlot: sm.key }); }}
                                                  disabled={!s(j.jobPic)}
                                                  title={s(j.jobPic) ? 'Send runner link via WhatsApp' : 'Assign a PIC before sending'}
                                                  aria-label={`Send runner link for ${s(j.vehicleNumber) || 'job'} (${sm.label})`}
                                                  className="interactive ml-auto inline-flex h-6 shrink-0 items-center rounded-md bg-[var(--color-primary)] px-2 text-[10px] font-extrabold uppercase tracking-label text-black hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-40"
                                                >
                                                  Send
                                                </button>
                                              </div>
                                            </FieldRow>
                                            <FieldRow label="Return By"><EditCell value={s(j.retBy)} jobId={j.id} field="retBy" onSave={handleSave} /></FieldRow>
                                          </div>
                                        </div>

                                        {/* Right: Vehicle & Notes */}
                                        <div className="rounded-lg border border-neutral-200 overflow-hidden">
                                          <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200">
                                            <h4 className="text-xs font-bold text-charcoal">Vehicle & Notes</h4>
                                          </div>
                                          <div className="px-4 py-3 grid grid-cols-2 gap-3">
                                            <FieldRow label="Replacement Vehicle">
                                              <EditSelect
                                                value={s(j.replacementVehicle)}
                                                jobId={j.id}
                                                field="replacementVehicle"
                                                options={[{ value: 'Yes', label: 'Yes' }, { value: 'No', label: 'No' }]}
                                                onSave={handleSave}
                                              />
                                            </FieldRow>
                                            <FieldRow label="Repl. Model">
                                              <span className="text-xs text-neutral-700">
                                                {s(j.replacementVehicleModel) || <span className="text-neutral-300">—</span>}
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

                                      {/* Runner progress — manager-side view of handoff status */}
                                      <div className="mt-4 rounded-lg border border-neutral-200 overflow-hidden">
                                        <div className="bg-neutral-50 px-4 py-2 border-b border-neutral-200 flex items-center justify-between gap-2">
                                          <div className="flex items-baseline gap-2 min-w-0">
                                            <h4 className="text-xs font-bold text-charcoal">Runner Progress</h4>
                                            {j.latestJobRef && (
                                              <span className="font-mono text-[11px] font-semibold tracking-wider text-neutral-500 truncate">
                                                · {j.latestJobRef}
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => setConfirmRevoke({ job: j, timeSlot: sm.key, mode: 'REASSIGN' })}
                                              disabled={!(j.activeRunnerCount && j.activeRunnerCount > 0)}
                                              className="interactive inline-flex h-6 items-center rounded-md border border-neutral-200 bg-white px-2 text-[10px] font-extrabold uppercase tracking-label text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
                                              title={j.activeRunnerCount ? 'Revoke active link + assign new runner' : 'No active runner link'}
                                              aria-label={`Reassign runner for ${s(j.vehicleNumber) || 'job'} (${sm.label})`}
                                            >
                                              Reassign
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setConfirmRevoke({ job: j, timeSlot: sm.key, mode: 'CANCEL' })}
                                              disabled={!(j.activeRunnerCount && j.activeRunnerCount > 0)}
                                              className="interactive inline-flex h-6 items-center rounded-md border border-red-200 bg-red-50 px-2 text-[10px] font-extrabold uppercase tracking-label text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
                                              title={j.activeRunnerCount ? 'Revoke link + clear runner assignment' : 'No active runner link'}
                                              aria-label={`Cancel runner assignment for ${s(j.vehicleNumber) || 'job'} (${sm.label})`}
                                            >
                                              Cancel
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setSendTarget({ job: j, timeSlot: sm.key })}
                                              disabled={!s(j.jobPic)}
                                              className="interactive inline-flex h-6 items-center rounded-md bg-[var(--color-primary)] px-2 text-[10px] font-extrabold uppercase tracking-label text-black hover:bg-[var(--color-primary-dark)] disabled:cursor-not-allowed disabled:opacity-40"
                                              title={s(j.jobPic) ? 'Send another runner link' : 'Assign a PIC before sending'}
                                              aria-label={`Send new runner link for ${s(j.vehicleNumber) || 'job'} (${sm.label})`}
                                            >
                                              Send new link
                                            </button>
                                          </div>
                                        </div>
                                        <div className="px-4 py-3">
                                          <RunnerTimeline jobId={j.id} />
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

      {/* ── BACKLOG: WAIT LIST / RENTAL (inline above Breakdown Jobs) ── */}
      {view === 'table' && detail && (
        <BacklogRail
          returns={detail.slots.RETURNS ?? []}
          waitlist={(waitlistData?.data ?? []).map((w) => ({
            id: w.id,
            vehicleNumber: w.vehicleNumber,
            company: w.company,
            jobScope: w.jobScope,
            status: w.status,
            jobPic: w.jobPic,
            replacementVehicle: w.replacementVehicle,
            waitingSince: w.jobDate,
          }))}
          onJobClick={(id) => setExpandedId(id)}
          onPromote={(id) => {
            // Lookup in Wait List first, then in Rental (RETURNS slot).
            const waitlistJob = (waitlistData?.data ?? []).find((w) => w.id === id);
            if (waitlistJob) {
              setPromoteJob(waitlistJob);
              return;
            }
            const rentalJob = (detail.slots.RETURNS ?? []).find((j) => j.id === id);
            if (rentalJob) {
              setPromoteJob({
                id: rentalJob.id,
                jobDate: date,
                jobPic: rentalJob.jobPic,
                vehicleNumber: rentalJob.vehicleNumber,
                vehicleModel: rentalJob.vehicleModel,
                replacementVehicle: rentalJob.replacementVehicle,
                company: rentalJob.company,
                jobScope: rentalJob.jobScope,
                status: rentalJob.status,
                taskStatus: rentalJob.taskStatus ?? '',
              });
            }
          }}
        />
      )}

      {promoteJob && (() => {
        const capacityByDate: Record<string, Record<string, number>> = {};
        for (const [iso, source] of [
          [date, detail?.slots] as const,
          [tomorrowIso, tomorrowDetail?.data?.slots] as const,
        ]) {
          if (!source) continue;
          const remaining: Record<string, number> = {};
          for (const m of TIMED_SLOT_META) {
            const used = source[m.key]?.length ?? 0;
            remaining[m.key] = (m.maxSlots ?? 0) - used;
          }
          capacityByDate[iso] = remaining;
        }
        return (
          <PromoteModal
            vehicleNumber={promoteJob.vehicleNumber}
            currentDate={(promoteJob.jobDate ?? '').slice(0, 10)}
            capacityByDate={capacityByDate}
            slotMeta={TIMED_SLOT_META
              .filter((m) => m.maxSlots != null)
              .map((m) => ({ key: m.key, label: m.label, maxSlots: m.maxSlots! }))}
            onClose={() => setPromoteJob(null)}
            onConfirm={async (targetDate, targetSlot) => {
              try {
                const res = await fetch('/api/detailing', {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    id: promoteJob.id,
                    timeSlot: targetSlot,
                    jobDate: targetDate,
                  }),
                });
                const json = await res.json();
                if (!res.ok || !json.success) throw new Error(json.error || 'Promote failed');
                const label = TIMED_SLOT_META.find((m) => m.key === targetSlot)?.label ?? targetSlot;
                toast.success(`Promoted to ${label} · ${targetDate}`);
                queryClient.invalidateQueries({ queryKey: ['detailing'] });
                queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
                setPromoteJob(null);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Promote failed');
              }
            }}
          />
        );
      })()}

      {sendTarget && (() => {
        const { job: sj, timeSlot: ts } = sendTarget;
        const slotLabel = TIMED_SLOT_META.find((m) => m.key === ts)?.label ?? ts;
        return (
          <SendToRunnerModal
            jobId={sj.id}
            vehicleNumber={sj.vehicleNumber}
            defaultName={sj.pickUpBy || sj.jobPic}
            defaultPhone={sj.contactNumber}
            defaultTimeSlot={slotLabel}
            defaultAddress={sj.address}
            company={sj.company}
            jobScope={sj.jobScope}
            onClose={() => setSendTarget(null)}
          />
        );
      })()}

      <RunnerRevokeModal
        state={confirmRevoke}
        revoking={revoking}
        onClose={() => setConfirmRevoke(null)}
        onConfirm={async () => {
          if (!confirmRevoke) return;
          const { job: rj, timeSlot: rts, mode } = confirmRevoke;
          setRevoking(true);
          try {
            const res = await fetch('/api/runner/revoke', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ jobId: rj.id, mode }),
            });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.success) throw new Error(json.error || 'Revoke failed');
            await queryClient.invalidateQueries({ queryKey: ['runner-tokens', rj.id] });
            await queryClient.invalidateQueries({ queryKey: ['detailing'] });
            setConfirmRevoke(null);
            if (mode === 'REASSIGN') {
              setSendTarget({ job: rj, timeSlot: rts });
            }
          } catch (err) {
            console.error('[revoke]', err);
            alert(err instanceof Error ? err.message : 'Revoke failed');
          } finally {
            setRevoking(false);
          }
        }}
      />

      {/* ── BREAKDOWN JOBS SECTION ── */}
      {view === 'table' && (
        <BreakdownJobsSection
          collapsed={!!collapsed['BREAKDOWNS']}
          onToggle={() => toggleCollapse('BREAKDOWNS')}
        />
      )}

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

// ── Goldbell Classic KPI card ──────────────────────────────
function KpiCard({
  label,
  value,
  accent = false,
  size = 'sm',
  className = '',
}: {
  label: string;
  value: string | number;
  accent?: boolean;
  size?: 'sm' | 'lg';
  className?: string;
}) {
  // size=lg cards live inside a flex-wrap rail (md+); flex-1 + min-w-[100px]
  // lets them share row width and wrap onto a new line instead of horizontal-scrolling.
  const pad = size === 'lg' ? 'flex-1 min-w-[100px] basis-[100px] px-4 py-2' : 'px-3 py-2';
  const valCls = size === 'lg' ? 'text-xl' : 'text-lg';
  return (
    <div
      role="group"
      aria-label={label}
      className={`relative overflow-hidden rounded-md border border-[var(--color-gb-divider)] bg-white ${pad} text-center transition-shadow hover:shadow-sm ${className}`}
    >
      <span
        className={`absolute left-0 top-0 h-full w-[3px] ${accent ? 'bg-[var(--color-gb-gold)]' : 'bg-[var(--color-gb-divider)]'}`}
      />
      <dl className="contents">
        <dd
          className={`font-display ${valCls} font-extrabold leading-tight tabular-nums ${accent ? 'text-[var(--color-gb-gold-deep)]' : 'text-[var(--color-gb-ink-heading)]'}`}
        >
          {value}
        </dd>
        <dt className="truncate text-xs uppercase tracking-section text-[var(--color-gb-ink-soft)]">
          {label}
        </dt>
      </dl>
    </div>
  );
}

// ── Create Job Modal ──────────────────────────────────────
function CreateJobModal({ date, pics: _pics, onClose, onCreated, initialSlot }: { date: string; pics: string[]; onClose: () => void; onCreated: () => void; initialSlot?: string }) {
  const currentUserName = useCurrentUserName();
  const [form, setForm] = useState<Record<string, string>>({
    timeSlot: initialSlot || '0930',
    status: 'PENDING',
    date,
  });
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
  const textareaCls = "w-full rounded-lg border border-neutral-200 px-3 py-2 text-xs focus:border-charcoal focus:outline-none resize-y";
  const cardCls = "rounded-2xl border border-[#E8E0D8] bg-white p-5";
  const reqMark = <span className="text-red-500" aria-hidden="true">*</span>;

  // Submit gate — required fields must be non-empty before the primary
  // button enables. Keeps the happy path scannable without a ValidationMessage
  // primitive in this pass.
  const requiredReady =
    Boolean(form.vehicleNumber?.trim()) &&
    Boolean(form.jobScope?.trim()) &&
    Boolean(form.date?.trim()) &&
    Boolean(form.timeSlot?.trim());

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.vehicleNumber) { setError('Vehicle number required'); return; }
    if (!form.jobScope) { setError('Job scope required'); return; }
    setSubmitting(true);
    setError('');
    try {
      // Preserve original payload contract — form.date wins, parent `date`
      // prop is the fallback for older call sites.
      const payload = { ...form, date: form.date || date };
      const res = await fetch('/api/detailing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Failed'); }
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setSubmitting(false);
    }
  }

  const headerDate = new Date(((form.date || date) + 'T00:00:00')).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-end sm:items-start justify-center bg-black/40 sm:pt-16 overflow-y-auto"
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
    >
      <div className="w-full max-w-2xl bg-white shadow-2xl animate-fade-in rounded-t-2xl sm:rounded-xl sm:mx-4 sm:mb-8 flex flex-col max-h-[90vh] overflow-hidden">
        {/* Mobile bottom-sheet grabber */}
        <div className="sm:hidden flex justify-center pt-2 pb-1 shrink-0">
          <span className="block h-1 w-10 rounded-full bg-neutral-300" />
        </div>

        {/* Sticky header — mirrors the RunnerClaimsTab Dialog header pattern */}
        <div className="flex items-center justify-between border-b border-neutral-100 px-4 sm:px-6 py-3 sm:py-4 sticky top-0 bg-white z-10 shrink-0">
          <h2 className="text-base sm:text-lg font-semibold text-charcoal truncate pr-2">
            Add New Job — {headerDate}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-9 w-9 shrink-0 flex items-center justify-center rounded-lg hover:bg-neutral-100 text-neutral-400"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form
          id="create-job-form"
          onSubmit={handleSubmit}
          className="flex flex-col min-h-0 flex-1"
        >
          {/* Scrollable body — sections scroll, sticky footer stays visible */}
          <div className="max-h-[80dvh] overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-4 bg-[#FAF8F5]">

            {/* ── Vehicle ── */}
            <section className={cardCls} aria-labelledby="sec-vehicle">
              <p className="crm-caption">Section</p>
              <h3 id="sec-vehicle" className="crm-heading mt-1">Vehicle</h3>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls} htmlFor="cj-vehicleNumber">Vehicle Number {reqMark}</label>
                  <input
                    id="cj-vehicleNumber"
                    value={form.vehicleNumber || ''}
                    onChange={(e) => set('vehicleNumber', e.target.value.toUpperCase())}
                    placeholder="e.g. SNU8247B"
                    className={inputCls}
                    required
                    aria-required="true"
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-vehicleModel">Vehicle Model</label>
                  <input id="cj-vehicleModel" value={form.vehicleModel || ''} onChange={(e) => set('vehicleModel', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-replacementVehicle">Replacement Vehicle</label>
                  <input id="cj-replacementVehicle" value={form.replacementVehicle || ''} onChange={(e) => set('replacementVehicle', e.target.value.toUpperCase())} placeholder="Optional" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-replacementVehicleModel">Replacement Model</label>
                  <input id="cj-replacementVehicleModel" value={form.replacementVehicleModel || ''} onChange={(e) => set('replacementVehicleModel', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-backToBack">Back-To-Back</label>
                  <input id="cj-backToBack" value={form.backToBack || ''} onChange={(e) => set('backToBack', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-rplVehLocation">Rpl Veh Location</label>
                  <input id="cj-rplVehLocation" value={form.rplVehLocation || ''} onChange={(e) => set('rplVehLocation', e.target.value)} className={inputCls} />
                </div>
              </div>
            </section>

            {/* ── Customer ── */}
            <section className={cardCls} aria-labelledby="sec-customer">
              <p className="crm-caption">Section</p>
              <h3 id="sec-customer" className="crm-heading mt-1">Customer</h3>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls} htmlFor="cj-company">Company</label>
                  <input id="cj-company" value={form.company || ''} onChange={(e) => set('company', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-username">Username (Driver)</label>
                  <input id="cj-username" value={form.username || ''} onChange={(e) => set('username', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-contactNumber">Contact Number</label>
                  <input id="cj-contactNumber" value={form.contactNumber || ''} onChange={(e) => set('contactNumber', e.target.value)} className={inputCls} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls} htmlFor="cj-address">Address</label>
                  <input id="cj-address" value={form.address || ''} onChange={(e) => set('address', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-userEmail">User Email</label>
                  <input id="cj-userEmail" value={form.userEmail || ''} onChange={(e) => set('userEmail', e.target.value)} type="email" className={inputCls} />
                </div>
              </div>
            </section>

            {/* ── Job Details ── */}
            <section className={cardCls} aria-labelledby="sec-job-details">
              <p className="crm-caption">Section</p>
              <h3 id="sec-job-details" className="crm-heading mt-1">Job Details</h3>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls} htmlFor="cj-jobType">Job Type</label>
                  <input id="cj-jobType" value={form.jobType || ''} onChange={(e) => set('jobType', e.target.value)} placeholder="e.g. Open Rental" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-jobTime">Job Time</label>
                  <input id="cj-jobTime" value={form.jobTime || ''} onChange={(e) => set('jobTime', e.target.value)} placeholder="e.g. 0930hrs" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-jobTiming">Job Timing</label>
                  <input id="cj-jobTiming" value={form.jobTiming || ''} onChange={(e) => set('jobTiming', e.target.value)} placeholder="e.g. AM / PM" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-detailId">Detail ID</label>
                  <input id="cj-detailId" value={form.detailId || ''} onChange={(e) => set('detailId', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-pitstopOrderId">Pitstop Order ID</label>
                  <input id="cj-pitstopOrderId" value={form.pitstopOrderId || ''} onChange={(e) => set('pitstopOrderId', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-status">Status</label>
                  <select id="cj-status" value={form.status} onChange={(e) => set('status', e.target.value)} className={inputCls}>
                    {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className={labelCls} htmlFor="cj-jobScope">Job Scope {reqMark}</label>
                  <textarea
                    id="cj-jobScope"
                    value={form.jobScope || ''}
                    onChange={(e) => set('jobScope', e.target.value)}
                    rows={2}
                    className={textareaCls}
                    required
                    aria-required="true"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className={labelCls} htmlFor="cj-remarks">Remarks</label>
                  <textarea id="cj-remarks" value={form.remarks || ''} onChange={(e) => set('remarks', e.target.value)} rows={2} className={textareaCls} />
                </div>
              </div>
            </section>

            {/* ── Schedule ── */}
            <section className={cardCls} aria-labelledby="sec-schedule">
              <p className="crm-caption">Section</p>
              <h3 id="sec-schedule" className="crm-heading mt-1">Schedule</h3>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls} htmlFor="cj-date">Date {reqMark}</label>
                  <input
                    id="cj-date"
                    type="date"
                    value={form.date || ''}
                    onChange={(e) => set('date', e.target.value)}
                    className={inputCls}
                    required
                    aria-required="true"
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-timeSlot">Time Slot {reqMark}</label>
                  <select
                    id="cj-timeSlot"
                    value={form.timeSlot}
                    onChange={(e) => set('timeSlot', e.target.value)}
                    className={inputCls}
                    required
                    aria-required="true"
                  >
                    {SLOT_META.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                </div>
              </div>
            </section>

            {/* ── Assignment ── */}
            <section className={cardCls} aria-labelledby="sec-assignment">
              <p className="crm-caption">Section</p>
              <h3 id="sec-assignment" className="crm-heading mt-1">Assignment</h3>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls} htmlFor="cj-jobPic">Job PIC</label>
                  <input
                    id="cj-jobPic"
                    value={form.jobPic || ''}
                    readOnly
                    className={`${inputCls} bg-neutral-50 text-neutral-600`}
                    placeholder="Auto-assigned from login"
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-pickUpBy">Pick Up By</label>
                  <input id="cj-pickUpBy" value={form.pickUpBy || ''} onChange={(e) => set('pickUpBy', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-retBy">Return By</label>
                  <input id="cj-retBy" value={form.retBy || ''} onChange={(e) => set('retBy', e.target.value)} className={inputCls} />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className={labelCls} htmlFor="cj-sendToWorkshop">Send to Workshop</label>
                  <input id="cj-sendToWorkshop" value={form.sendToWorkshop || ''} onChange={(e) => set('sendToWorkshop', e.target.value)} className={inputCls} />
                </div>
              </div>
            </section>

            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}
          </div>

          {/* Sticky footer — sibling of scroll container, stays pinned */}
          <div className="sticky bottom-0 border-t border-[#E8E0D8] bg-white px-5 py-3 flex justify-end gap-2 z-10">
            <Button type="button" variant="command" onClick={onClose}>Cancel</Button>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting || !requiredReady}
              loading={submitting}
            >
              {submitting ? 'Creating…' : 'Create job'}
            </Button>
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
  const getFresh = useFreshRegistry();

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
        className={`flex w-full items-center justify-between gap-3 rounded-t-xl bg-red-600 px-4 py-2.5 text-white ${collapsed ? 'rounded-b-xl' : ''}`}
      >
        <div className="flex items-center gap-3">
          <svg className={`h-4 w-4 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
          </svg>
          <h2 className="text-sm font-bold tracking-wide">Breakdown Jobs</h2>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${rows.length > 0 ? 'bg-white text-red-700' : 'bg-white/25'}`}>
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
                  <div key={b.id} className={`px-4 py-3 ${glowClass(getFresh('breakdown', b.id))}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-charcoal text-sm">{b.vehicle?.vehicleNumber || '—'}</p>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${urgencyTone(b.urgency, b.severity)}`}>
                            {b.urgency || b.severity}
                          </span>
                          {b.towRequired && (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Tow</span>
                          )}
                        </div>
                        {b.vehicle?.model && (
                          <p className="mt-0.5 truncate text-xs text-neutral-500">{b.vehicle.model}</p>
                        )}
                      </div>
                      <span className="shrink-0 whitespace-nowrap text-xs text-neutral-400">
                        {b.minutesSinceReport}m
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs text-neutral-700">{b.summary}</p>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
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
                      <th className="label-th px-3 py-3 text-left">Vehicle</th>
                      <th className="label-th hidden px-3 py-3 text-left lg:table-cell">Model</th>
                      <th className="label-th px-3 py-3 text-left">Urgency</th>
                      <th className="label-th px-3 py-3 text-left">Customer</th>
                      <th className="label-th hidden px-3 py-3 text-left lg:table-cell">Phone</th>
                      <th className="label-th hidden px-3 py-3 text-left lg:table-cell">Location</th>
                      <th className="label-th px-3 py-3 text-left">Reported</th>
                      <th className="label-th px-3 py-3 text-left">Summary</th>
                      <th className="label-th hidden px-3 py-3 text-left lg:table-cell">Workshop</th>
                      <th className="label-th px-3 py-3 text-left">Tow</th>
                      <th className="label-th hidden px-3 py-3 text-left lg:table-cell">CCE</th>
                      <th className="label-th hidden px-3 py-3 text-left lg:table-cell">Assigned</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {rows.map((b) => (
                      <tr key={b.id} className={`transition-colors hover:bg-neutral-50/50 ${glowClass(getFresh('breakdown', b.id))}`}>
                        <td className="px-3 py-2.5 font-semibold text-charcoal">{b.vehicle?.vehicleNumber || '—'}</td>
                        <td className="hidden max-w-[160px] truncate px-3 py-2.5 text-neutral-600 lg:table-cell" title={b.vehicle?.model || ''}>{b.vehicle?.model || '—'}</td>
                        <td className="px-3 py-2.5">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${urgencyTone(b.urgency, b.severity)}`}>
                            {b.urgency || b.severity}
                          </span>
                        </td>
                        <td className="max-w-[160px] truncate px-3 py-2.5 text-neutral-600" title={b.customerName || ''}>{b.customerName || '—'}</td>
                        <td className="hidden px-3 py-2.5 font-mono text-neutral-600 lg:table-cell">{b.customerPhone || '—'}</td>
                        <td className="hidden max-w-[160px] truncate px-3 py-2.5 text-neutral-600 lg:table-cell" title={b.location || ''}>{b.location || '—'}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-neutral-500">
                          {fmtTime(b.reportedAt)}
                          <span className="ml-1 text-neutral-400">({b.minutesSinceReport}m)</span>
                        </td>
                        <td className="max-w-[260px] truncate px-3 py-2.5 text-neutral-700" title={b.summary}>{b.summary}</td>
                        <td className="hidden max-w-[140px] truncate px-3 py-2.5 text-neutral-600 lg:table-cell" title={b.workshopName || ''}>{b.workshopName || '—'}</td>
                        <td className="px-3 py-2.5">
                          {b.towRequired ? (
                            <span className="inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Yes</span>
                          ) : '—'}
                          {b.towVendor && <span className="ml-1 text-neutral-500">{b.towVendor}</span>}
                        </td>
                        <td className="hidden px-3 py-2.5 text-neutral-600 lg:table-cell">{b.assignedCce || b.vehicle?.cceOwner || '—'}</td>
                        <td className="hidden px-3 py-2.5 text-neutral-600 lg:table-cell">{b.assignedToUser?.fullName || '—'}</td>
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
