'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useId } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/textarea';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import SkeletonRow from '@/components/ui/SkeletonRow';
import SkeletonCard from '@/components/ui/SkeletonCard';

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
          ? new Date(value).toLocaleDateString('en-SG', { day: 'numeric', month: 'short' })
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

const AVAILABLE_STATUSES = ['CHECK_IN', 'PENDING', 'ONGOING', 'ADDITIONAL_QUOTE', 'COMPLETED', 'CANCELLED'];

// react-doctor-disable-next-line react-doctor/no-giant-component -- workshop hub with create modal + filter chips + table; sub-components inline-rendered, parent owns shared state
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- mixed modal/form/filter state; each slice has independent lifecycle
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function WorkshopPage() {
  // TODO: refactor to useReducer (8 useState — modal create form + list filters mixed)
  const [showCreate, setShowCreate] = useState(false);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [workshopName, setWorkshopName] = useState('');
  const [repairType, setRepairType] = useState('SERVICING');
  const [mileageIn, setMileageIn] = useState('');
  const [wsNotes, setWsNotes] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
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

  const jobs = data?.data ?? [];
  const isFiltering = Boolean(trimmedSearch || statusFilter);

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
          <Button onClick={() => setShowCreate(true)}>
            + Check In Vehicle
          </Button>
        }
      />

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
              <Button type="submit" disabled={createMutation.isPending}>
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
                  <th className="px-4 py-3 text-left label-th">Days In</th>
                  <th className="px-4 py-3 text-left label-th">Est. Ready</th>
                  <th className="px-4 py-3 text-left label-th">Quote</th>
                  <th className="px-4 py-3 text-left label-th min-w-[140px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {Array.from({ length: 5 }).map((_, i) => (
                  <SkeletonRow key={i} cols={8} />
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
              <Button variant="outline" onClick={() => setShowCreate(true)}>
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
                    <th className="px-4 py-3 text-left label-th">Days In</th>
                    <th className="px-4 py-3 text-left label-th">Est. Ready</th>
                    <th className="px-4 py-3 text-left label-th">Quote</th>
                    <th className="px-4 py-3 text-left label-th min-w-[140px]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {jobs.map((j) => (
                    <tr key={j.id} className="hover:bg-amber-50/30 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-charcoal">{j.vehicle.vehicleNumber}</p>
                        <p className="text-xs text-neutral-400 truncate max-w-[160px]">{j.vehicle.model}</p>
                      </td>
                      <td className="px-4 py-3 text-neutral-600">{j.workshopName}</td>
                      <td className="px-4 py-3"><StatusBadge tone="neutral" size="sm">{j.repairType.replace(/_/g, ' ')}</StatusBadge></td>
                      <td className="px-4 py-3"><StatusBadge status={j.status} size="sm" /></td>
                      <td className="px-4 py-3"><span className={`text-sm font-medium ${j.daysInWorkshop >= 7 ? 'text-red-600' : j.daysInWorkshop >= 3 ? 'text-amber-600' : 'text-neutral-600'}`}>{j.daysInWorkshop}d</span></td>
                      {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                      <td className="px-4 py-3 text-xs text-neutral-500" suppressHydrationWarning>
                        <EditableReadyDate value={j.estimatedReadyAt} onSave={(iso) => updateMutation.mutate({ id: j.id, payload: { estimatedReadyAt: iso } })} />
                      </td>
                      <td className="px-4 py-3 text-xs">{j.quotationAmount ? `$${j.quotationAmount.toLocaleString()}` : '—'}{j.quotationStatus && <StatusBadge status={j.quotationStatus} size="sm" className="ml-1" />}</td>
                      <td className="px-4 py-3 min-w-[140px]">{(() => { const ts = transitionsFor(j); return ts.length > 0 && <Select aria-label={`Change status for workshop job ${j.vehicle.vehicleNumber}`} value="" onChange={(e) => { if (e.target.value) updateMutation.mutate({ id: j.id, payload: { status: e.target.value } }); }} options={[{ label: 'Action...', value: '' }, ...ts.map((t) => ({ label: t.label, value: t.value }))]} />; })()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-neutral-100">
              {jobs.map((j) => (
                <div key={j.id} className="px-4 py-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-charcoal">{j.vehicle.vehicleNumber}</p>
                      <p className="text-xs text-neutral-500 truncate">{j.vehicle.model}</p>
                    </div>
                    <StatusBadge status={j.status} size="sm" className="shrink-0" />
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-neutral-500">
                    <span>{j.workshopName}</span>
                    <StatusBadge tone="neutral" size="sm">{j.repairType.replace(/_/g, ' ')}</StatusBadge>
                    <span className={j.daysInWorkshop >= 7 ? 'text-red-600 font-medium' : j.daysInWorkshop >= 3 ? 'text-amber-600' : ''}>{j.daysInWorkshop}d</span>
                    {j.quotationAmount && <span>${j.quotationAmount.toLocaleString()}</span>}
                    <span className="inline-flex items-center gap-1">Ready:<EditableReadyDate value={j.estimatedReadyAt} onSave={(iso) => updateMutation.mutate({ id: j.id, payload: { estimatedReadyAt: iso } })} /></span>
                  </div>
                  {(() => { const ts = transitionsFor(j); return ts.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {ts.map((t) => (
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
                    </div>
                  ); })()}
                </div>
              ))}
            </div>
        </div>
      )}
    </div>
  );
}
