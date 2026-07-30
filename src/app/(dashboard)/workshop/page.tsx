'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Fragment, useMemo, useState, useId } from 'react';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import SkeletonRow from '@/components/ui/SkeletonRow';
import SkeletonCard from '@/components/ui/SkeletonCard';
import CustomerUpdateButton from './_components/CustomerUpdateButton';
import QuotationPanel from './_components/QuotationPanel';
import WorkshopSummary from './_components/WorkshopSummary';
import Modal from '@/components/ui/modal';
import WorkshopHistoryPanel from '@/components/fleet/WorkshopHistoryPanel';

interface WorkshopJob {
  id: string;
  vehicleId: string;
  workshopName: string;
  workOrderNumber: string | null;
  repairType: string;
  status: string;
  mileageIn: number | null;
  quotationAmount: number | null;
  quotationStatus: string | null;
  estimatedReadyAt: string | null;
  nextWorkshopJob: string | null;
  checkedInAt: string;
  completedAt: string | null;
  notes: string | null;
  daysInWorkshop: number;
  vehicle: { vehicleNumber: string; model: string; vehicleType: string | null; cceOwner: string | null };
  createdBy: { fullName: string } | null;
}

const STATUS_TRANSITIONS: Record<string, { value: string; label: string }[]> = {
  CHECK_IN: [{ value: 'PENDING', label: 'Pending Parts' }, { value: 'ONGOING', label: 'Start Repair' }],
  PENDING: [{ value: 'ONGOING', label: 'Start Repair' }],
  ONGOING: [{ value: 'COMPLETED', label: 'Mark Complete' }, { value: 'ADDITIONAL_QUOTE', label: 'Additional Quote' }],
  ADDITIONAL_QUOTE: [{ value: 'ONGOING', label: 'Resume Repair' }],
};

// For ACCIDENT_REPAIR jobs, expose a direct "Repair Completed" action at any
// active status — on transition to COMPLETED the workshop PATCH also flips the
// matching accident case section to 'Repair Completed'.
function transitionsFor(job: WorkshopJob): { value: string; label: string }[] {
  const base = STATUS_TRANSITIONS[job.status] ?? [];
  if (job.repairType === 'ACCIDENT_REPAIR' && ['CHECK_IN', 'PENDING', 'ONGOING', 'ADDITIONAL_QUOTE'].includes(job.status)) {
    const hasCompleted = base.some((t) => t.value === 'COMPLETED');
    const extra = hasCompleted ? [] : [{ value: 'COMPLETED', label: 'Repair Completed' }];
    // Also rename the default 'Mark Complete' → 'Repair Completed' for accident repairs
    const relabeled = base.map((t) => t.value === 'COMPLETED' ? { ...t, label: 'Repair Completed' } : t);
    return [...relabeled, ...extra];
  }
  return base;
}

const REPAIR_TYPES = [
  { value: 'SERVICING', label: 'Servicing' },
  { value: 'ACCIDENT_REPAIR', label: 'Accident Repair' },
  { value: 'LTA_INSPECTION', label: 'LTA Inspection' },
  { value: 'GENERAL_REPAIR', label: 'General Repair' },
  { value: 'BODY_WORK', label: 'Body Work' },
];

// ISO date helpers — store at noon UTC so the calendar day is stable across
// the SG timezone in both the date-input prefill and the display formatter.
const toDateInput = (v: string | null) => (v ? new Date(v).toISOString().slice(0, 10) : '');
const toReadyIso = (d: string) => (d ? new Date(`${d}T12:00:00Z`).toISOString() : null);

/** Inline-editable "Est. Ready" date cell. Commits on blur/Enter, cancels on Escape. */
function EditableReadyDate({ value, onSave }: { value: string | null; onSave: (iso: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => toDateInput(value));

  if (!editing) {
    return (
      <button
        type="button"
        aria-label="Edit estimated ready date"
        title="Click to edit"
        className="interactive -mx-1 cursor-pointer rounded px-1 text-left text-xs hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        onClick={() => { setDraft(toDateInput(value)); setEditing(true); }}
      >
        {value
          ? new Date(value).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'Asia/Singapore' })
          : <span className="text-neutral-300">—</span>}
      </button>
    );
  }

  const commit = () => {
    if (draft !== toDateInput(value)) onSave(toReadyIso(draft));
    setEditing(false);
  };

  return (
    <input
      type="date"
      aria-label="Edit estimated ready date"
      ref={(el) => el?.focus()}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') { setDraft(toDateInput(value)); setEditing(false); }
      }}
      className="w-[8.5rem] rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
    />
  );
}

/** Inline-editable "Next Job" text cell. Commits on blur/Enter, cancels on Escape. */
function EditableNextJob({ value, onSave }: { value: string | null; onSave: (next: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => value ?? '');

  if (!editing) {
    return (
      <button
        type="button"
        aria-label="Edit next workshop job"
        title="Click to edit"
        className="interactive -mx-1 cursor-pointer rounded px-1 text-left text-xs hover:bg-amber-50 hover:outline hover:outline-1 hover:outline-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        onClick={() => { setDraft(value ?? ''); setEditing(true); }}
      >
        {value
          ? <span className="block max-w-[160px] truncate">{value}</span>
          : <span className="text-neutral-300">—</span>}
      </button>
    );
  }

  const commit = () => {
    const next = draft.trim();
    if (next !== (value ?? '')) onSave(next || null);
    setEditing(false);
  };

  return (
    <input
      type="text"
      maxLength={255}
      aria-label="Edit next workshop job"
      ref={(el) => el?.focus()}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') { setDraft(value ?? ''); setEditing(false); }
      }}
      className="w-[10rem] rounded border border-amber-300 bg-amber-50 px-1 py-0.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
    />
  );
}

const AVAILABLE_STATUSES = ['CHECK_IN', 'PENDING', 'ONGOING', 'ADDITIONAL_QUOTE', 'COMPLETED', 'CANCELLED'];

type GroupBy = '' | 'workshop' | 'cce';

const GROUP_OPTIONS: { value: GroupBy; label: string }[] = [
  { value: '', label: 'None' },
  { value: 'workshop', label: 'Workshop' },
  { value: 'cce', label: 'CCE' },
];

/** Days in workshop: check-in → completion for completed jobs, check-in → now for active ones. */
function durationDays(j: Pick<WorkshopJob, 'checkedInAt' | 'completedAt'>): number {
  const end = j.completedAt ? new Date(j.completedAt).getTime() : Date.now();
  return Math.max(0, (end - new Date(j.checkedInAt).getTime()) / 86_400_000);
}

// Mirrors daysOutClass in replacements/page.tsx — >7d red, >3d amber.
function durationClass(days: number): string {
  if (days > 7) return 'text-red-600';
  if (days > 3) return 'text-amber-600';
  return 'text-neutral-600';
}

/** 1 decimal under 10 days, whole days beyond. */
const formatDuration = (days: number): string => (days >= 10 ? String(Math.round(days)) : days.toFixed(1));

// react-doctor-disable-next-line react-doctor/no-giant-component -- workshop hub with create modal + filter chips + table; sub-components inline-rendered, parent owns shared state
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed modal/form/filter state; each slice has independent lifecycle
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function WorkshopPage() {
  const { canDo } = useModulePermissions('workshop');
  // TODO: refactor to useReducer (8 useState — modal create form + list filters mixed)
  const [showCreate, setShowCreate] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [workshopName, setWorkshopName] = useState('');
  const [repairType, setRepairType] = useState('SERVICING');
  const [mileageIn, setMileageIn] = useState('');
  const [wsNotes, setWsNotes] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [groupBy, setGroupBy] = useState<GroupBy>('');
  const [quoteJob, setQuoteJob] = useState<WorkshopJob | null>(null);
  const [historyVehicle, setHistoryVehicle] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const searchId = useId();
  const statusFilterId = useId();
  const wsVehicleId = useId();
  const wsNameId = useId();
  const wsRepairTypeId = useId();
  const wsMileageId = useId();
  const wsNotesId = useId();

  const trimmedSearch = search.trim();
  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: WorkshopJob[] }>({
    queryKey: ['workshop', trimmedSearch, statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (trimmedSearch) params.set('q', trimmedSearch);
      if (statusFilter) params.set('status', statusFilter);
      // When searching, include completed/cancelled jobs too so users can find any job
      if (trimmedSearch) params.set('includeCompleted', '1');
      const qs = params.toString();
      const res = await fetch(`/api/workshop${qs ? '?' + qs : ''}`);
      if (!res.ok) {
        throw new Error(`Failed to load workshop jobs (${res.status})`);
      }
      return res.json();
    },
    retry: 1,
    retryDelay: 1000,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const createMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/workshop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workshop'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      setShowCreate(false);
      setVehicleNumber(''); setWorkshopName(''); setRepairType('SERVICING'); setMileageIn(''); setWsNotes('');
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/workshop?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workshop'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
    },
  });

  const jobs = useMemo(() => data?.data ?? [], [data]);
  const isFiltering = Boolean(trimmedSearch || statusFilter);

  // Sectioned rendering: label === null means a single flat (ungrouped) list.
  const displayGroups = useMemo(() => {
    if (!groupBy) return [{ key: '__all', label: null as string | null, items: jobs }];
    const map = new Map<string, WorkshopJob[]>();
    for (const j of jobs) {
      const key = groupBy === 'workshop' ? j.workshopName : (j.vehicle.cceOwner || 'Unassigned');
      const list = map.get(key);
      if (list) list.push(j);
      else map.set(key, [j]);
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, items]) => ({ key: label, label: label as string | null, items }));
  }, [jobs, groupBy]);

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Workshop"
        title="Workshop job tracker"
        description={
          isLoading && !data
            ? '— jobs'
            : isError
              ? 'Unable to load jobs'
              : isFiltering
                ? `${jobs.length} job${jobs.length === 1 ? '' : 's'} match filter`
                : `${jobs.length} active jobs`
        }
        actions={
          <>
            {<ExportButton
              items={[{ type: 'workshop', label: 'Workshop Jobs' }]}
              disabled={!canDo('export')}
              title={canDo('export') ? undefined : 'Not permitted for your role'}
            />}
            <Button
              onClick={() => setShowCreate(true)}
              disabled={!canDo('check-in')}
              title={canDo('check-in') ? undefined : 'Not permitted for your role'}
            >
              + Check In Vehicle
            </Button>
          </>
        }
      />

      <WorkshopSummary />

      {/* Search + filter toolbar */}
      <div className="card p-3 flex flex-col sm:flex-row gap-2">
        <div className="flex-1">
          <Input
            id={searchId}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vehicle, workshop, type, notes…"
          />
        </div>
        <div className="sm:w-48">
          <Select
            id={statusFilterId}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { label: 'All statuses', value: '' },
              ...AVAILABLE_STATUSES.map((s) => ({ label: s.replace(/_/g, ' '), value: s })),
            ]}
          />
        </div>
        <div
          role="group"
          aria-label="Group jobs by"
          className="inline-flex items-center self-start sm:self-auto rounded-lg border border-neutral-200 bg-neutral-50 p-0.5"
        >
          <span className="px-2 text-xs text-neutral-400 whitespace-nowrap">Group by</span>
          {GROUP_OPTIONS.map((o) => (
            <button
              key={o.value || 'none'}
              type="button"
              aria-pressed={groupBy === o.value}
              onClick={() => setGroupBy(o.value)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${groupBy === o.value ? 'bg-white text-charcoal shadow-sm' : 'text-neutral-500 hover:text-charcoal'}`}
            >
              {o.label}
            </button>
          ))}
        </div>
        {(search || statusFilter) && (
          <Button
            variant="outline"
            onClick={() => { setSearch(''); setStatusFilter(''); }}
          >
            Clear
          </Button>
        )}
      </div>

      {showCreate && (
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-charcoal">Check-in Vehicle to Workshop</h3>
          <form
            onSubmit={(e) => {
              // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission
              e.preventDefault();
              createMutation.mutate({
                vehicleNumber,
                workshopName,
                repairType,
                mileageIn: mileageIn ? parseInt(mileageIn) : undefined,
                notes: wsNotes || undefined,
              });
            }}
            className="mt-4 grid gap-3 grid-cols-1 sm:grid-cols-2"
          >
            <Input id={wsVehicleId} label="Vehicle Plate" required type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" />
            <Input id={wsNameId} label="Workshop Name" required type="text" value={workshopName} onChange={(e) => setWorkshopName(e.target.value)} placeholder="e.g. DPS Pandan" />
            <Select id={wsRepairTypeId} label="Repair Type" value={repairType} onChange={(e) => setRepairType(e.target.value)} options={REPAIR_TYPES} />
            <Input id={wsMileageId} label="Mileage In" type="number" value={mileageIn} onChange={(e) => setMileageIn(e.target.value)} placeholder="e.g. 50000" />
            <div className="sm:col-span-2">
              <Textarea id={wsNotesId} label="Notes" rows={3} value={wsNotes} onChange={(e) => setWsNotes(e.target.value)} placeholder="Optional remarks..." />
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <Button
                type="submit"
                disabled={createMutation.isPending || !canDo('check-in')}
                title={canDo('check-in') ? undefined : 'Not permitted for your role'}
              >
                {createMutation.isPending ? 'Creating...' : 'Check In'}
              </Button>
              <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            </div>
            {createMutation.isError && <p className="col-span-4 text-xs text-red-500">{createMutation.error.message}</p>}
          </form>
        </div>
      )}

      {isError ? (
        <EmptyState
          tone="error"
          title="Couldn't load workshop jobs"
          description={error instanceof Error ? error.message : 'Something went wrong while loading workshop jobs.'}
          action={<Button variant="secondary" onClick={() => refetch()}>Retry</Button>}
        />
      ) : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          {/* Desktop skeleton table — gold list-page header band */}
          <div className="crm-list-table hidden md:block rt-scroll rt-sticky-last-auto">
            <table className="w-full text-sm" aria-hidden role="presentation">
              <thead>
                <tr className="border-b border-neutral-100">
                  <th className="px-4 py-3 text-left label-th">Vehicle</th>
                  <th className="px-4 py-3 text-left label-th">Workshop</th>
                  <th className="px-4 py-3 text-left label-th">Type</th>
                  <th className="px-4 py-3 text-left label-th">Status</th>
                  <th className="px-4 py-3 text-left label-th">Duration</th>
                  <th className="px-4 py-3 text-left label-th">Est. Ready</th>
                  <th className="px-4 py-3 text-left label-th">Next Job</th>
                  <th className="px-4 py-3 text-left label-th">Quote</th>
                  <th className="px-4 py-3 text-left label-th min-w-[140px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {Array.from({ length: 5 }).map((_, i) => (
                  <SkeletonRow key={i} cols={9} />
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile skeleton cards */}
          <div className="md:hidden p-3 space-y-3" aria-hidden role="presentation">
            {Array.from({ length: 4 }).map((_, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        </div>
      ) : jobs.length === 0 ? (
        isFiltering ? (
          <EmptyState
            tone="neutral"
            title="No jobs match your filters"
            description="Clear filters to see all workshop jobs."
            action={
              <Button variant="outline" onClick={() => { setSearch(''); setStatusFilter(''); }}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            title="No workshop jobs"
            description="Check in a vehicle to create one."
            action={
              <Button
                variant="outline"
                onClick={() => setShowCreate(true)}
                disabled={!canDo('check-in')}
                title={canDo('check-in') ? undefined : 'Not permitted for your role'}
              >
                + Check In Vehicle
              </Button>
            }
          />
        )
      ) : (
        <div className="card overflow-hidden p-0">
            {/* Desktop table — gold list-page header band.
                 rt-scroll paints edge shadows when the table overflows;
                 rt-sticky-last-auto pins the Actions column in the 900-1280px
                 band so the status Select never scrolls out of reach. */}
            <div className="crm-list-table hidden md:block rt-scroll rt-sticky-last-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-neutral-100">
                    <th className="px-4 py-3 text-left label-th">Vehicle</th>
                    <th className="px-4 py-3 text-left label-th">Workshop</th>
                    <th className="px-4 py-3 text-left label-th">Type</th>
                    <th className="px-4 py-3 text-left label-th">Status</th>
                    <th className="px-4 py-3 text-left label-th">Duration</th>
                    <th className="px-4 py-3 text-left label-th">Est. Ready</th>
                    <th className="px-4 py-3 text-left label-th">Next Job</th>
                    <th className="px-4 py-3 text-left label-th">Quote</th>
                    <th className="px-4 py-3 text-left label-th min-w-[140px]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {displayGroups.map((g) => (
                    <Fragment key={g.key}>
                      {g.label !== null && (
                        <tr className="bg-charcoal">
                          <td colSpan={9} className="px-4 py-2">
                            <span className="flex items-center gap-2">
                              <span className="text-xs font-bold text-white">{g.label}</span>
                              <span className="text-xs text-white/50">{g.items.length}</span>
                            </span>
                          </td>
                        </tr>
                      )}
                      {g.items.map((j) => (
                    <tr key={j.id} className="hover:bg-amber-50/30 transition-colors">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          title={`Show all jobs for ${j.vehicle.vehicleNumber}`}
                          className="interactive cursor-pointer rounded font-semibold text-charcoal hover:text-amber-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                          onClick={() => setSearch(j.vehicle.vehicleNumber)}
                        >
                          {j.vehicle.vehicleNumber}
                        </button>
                        <p className="text-xs text-neutral-400 truncate max-w-[160px]">{j.vehicle.model}</p>
                      </td>
                      <td className="px-4 py-3 text-neutral-600">{j.workshopName}</td>
                      <td className="px-4 py-3"><StatusBadge tone="neutral" size="sm">{j.repairType.replace(/_/g, ' ')}</StatusBadge></td>
                      <td className="px-4 py-3"><StatusBadge status={j.status} size="sm" /></td>
                      <td className="px-4 py-3">{(() => { const days = durationDays(j); return <span className={`text-sm font-medium ${durationClass(days)}`} title={j.completedAt ? 'Check-in to completion' : 'Check-in to now'}>{formatDuration(days)}d</span>; })()}</td>
                      {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                      <td className="px-4 py-3 text-xs text-neutral-500" suppressHydrationWarning>
                        <EditableReadyDate value={j.estimatedReadyAt} onSave={(iso) => updateMutation.mutate({ id: j.id, payload: { estimatedReadyAt: iso } })} />
                      </td>
                      <td className="px-4 py-3 text-xs text-neutral-500">
                        <EditableNextJob value={j.nextWorkshopJob} onSave={(next) => updateMutation.mutate({ id: j.id, payload: { nextWorkshopJob: next } })} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-xs font-medium text-neutral-700 tabular-nums">
                            {j.quotationAmount ? `$${j.quotationAmount.toLocaleString()}` : '—'}
                          </span>
                          {j.quotationStatus && (
                            <StatusBadge status={j.quotationStatus} size="sm" />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 min-w-[140px]"><div className="flex items-center gap-2">{(() => { const ts = transitionsFor(j); return ts.length > 0 && <Select aria-label={`Change status for workshop job ${j.vehicle.vehicleNumber}`} value="" onChange={(e) => { if (e.target.value) updateMutation.mutate({ id: j.id, payload: { status: e.target.value } }); }} options={[{ label: 'Action...', value: '' }, ...ts.map((t) => ({ label: t.label, value: t.value }))]} />; })()}<Button variant="outline" size="sm" onClick={() => setQuoteJob(j)} aria-label={`View quotations for workshop job ${j.vehicle.vehicleNumber}`}>Quote</Button><Button variant="outline" size="sm" onClick={() => setHistoryVehicle(j.vehicle.vehicleNumber)} aria-label={`Workshop history for ${j.vehicle.vehicleNumber}`}>History</Button><CustomerUpdateButton job={j} /></div></td>
                    </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-neutral-100">
              {displayGroups.map((g) => (
                <Fragment key={g.key}>
                  {g.label !== null && (
                    <div className="bg-charcoal px-4 py-2 flex items-center gap-2">
                      <span className="text-xs font-bold text-white">{g.label}</span>
                      <span className="text-xs text-white/50">{g.items.length}</span>
                    </div>
                  )}
                  {g.items.map((j) => (
                <div key={j.id} className="px-4 py-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        title={`Show all jobs for ${j.vehicle.vehicleNumber}`}
                        className="interactive cursor-pointer rounded font-semibold text-charcoal hover:text-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                        onClick={() => setSearch(j.vehicle.vehicleNumber)}
                      >
                        {j.vehicle.vehicleNumber}
                      </button>
                      <p className="text-xs text-neutral-500 truncate">{j.vehicle.model}</p>
                    </div>
                    <StatusBadge status={j.status} size="sm" className="shrink-0" />
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    <span>{j.workshopName}</span>
                    <StatusBadge tone="neutral" size="sm">{j.repairType.replace(/_/g, ' ')}</StatusBadge>
                    {(() => { const days = durationDays(j); return <span className={`font-medium ${durationClass(days)}`}>{formatDuration(days)}d</span>; })()}
                    {j.quotationAmount || j.quotationStatus ? (
                      <span className="inline-flex flex-col items-start gap-1">
                        {j.quotationAmount ? (
                          <span className="font-medium text-neutral-700 tabular-nums">
                            ${j.quotationAmount.toLocaleString()}
                          </span>
                        ) : null}
                        {j.quotationStatus ? (
                          <StatusBadge status={j.quotationStatus} size="sm" />
                        ) : null}
                      </span>
                    ) : null}
                    <span className="inline-flex items-center gap-1">Ready:<EditableReadyDate value={j.estimatedReadyAt} onSave={(iso) => updateMutation.mutate({ id: j.id, payload: { estimatedReadyAt: iso } })} /></span>
                    <span className="inline-flex items-center gap-1">Next:<EditableNextJob value={j.nextWorkshopJob} onSave={(next) => updateMutation.mutate({ id: j.id, payload: { nextWorkshopJob: next } })} /></span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {transitionsFor(j).map((t) => (
                      <Button
                        key={t.value}
                        variant="outline"
                        size="sm"
                        onClick={() => updateMutation.mutate({ id: j.id, payload: { status: t.value } })}
                        aria-label={`${t.label} for workshop job ${j.vehicle.vehicleNumber}`}
                      >
                        {t.label}
                      </Button>
                    ))}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setQuoteJob(j)}
                      aria-label={`View quotations for workshop job ${j.vehicle.vehicleNumber}`}
                    >
                      Quote
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setHistoryVehicle(j.vehicle.vehicleNumber)}
                      aria-label={`Workshop history for ${j.vehicle.vehicleNumber}`}
                    >
                      History
                    </Button>
                  </div>
                </div>
                  ))}
                </Fragment>
              ))}
            </div>
        </div>
      )}

      {historyVehicle && (
        <Modal open onClose={() => setHistoryVehicle(null)} title={`Workshop history — ${historyVehicle}`}>
          <WorkshopHistoryPanel vehicleNumber={historyVehicle} />
        </Modal>
      )}

      {quoteJob && (
        <QuotationPanel
          key={quoteJob.id}
          jobId={quoteJob.id}
          vehicleNumber={quoteJob.vehicle.vehicleNumber}
          onClose={() => setQuoteJob(null)}
        />
      )}
    </div>
  );
}
