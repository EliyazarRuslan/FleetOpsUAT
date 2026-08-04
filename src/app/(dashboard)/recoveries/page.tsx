'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, useId, useEffect } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import ExportButton from '@/components/ui/ExportButton';
import PhotoUpload from '@/components/ui/PhotoUpload';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import Spinner from '@/components/ui/spinner';
import ScopeProgress from '@/components/command-center/ScopeProgress';
import SendToRunnerModal from '@/components/command-center/SendToRunnerModal';
import CreateJobModal from '@/app/(dashboard)/command-center/_components/CreateJobModal';
import WorkshopScopeEditor from '@/app/(dashboard)/command-center/_components/WorkshopScopeEditor';
import { normalizeWorkshopScopes, workshopScopesKey, type WorkshopScopePair } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { useEditableFields } from '@/hooks/useEditableFields';
import { todaySg } from '@/lib/sgTime';

interface BreakdownCase {
  id: string;
  vehicleId: string;
  status: string;
  severity: string;
  urgency: string | null;
  summary: string;
  location: string | null;
  towRequired: boolean;
  workshopName: string | null;
  recoveryTeam: string | null;
  towVendor: string | null;
  onsiteVendor: string | null;
  recoveryStatus: string | null;
  appointmentAt: string | null;
  customerName: string | null;
  customerPhone: string | null;
  incidentType: string | null;
  claimType: string | null;
  assignedTo: number | null;
  assignedCce: string | null;
  reportedAt: string;
  resolvedAt: string | null;
  minutesSinceReport: number;
  vehicle: { vehicleNumber: string; model: string; cceOwner: string | null };
  reportedByUser: { fullName: string } | null;
  assignedToUser: { fullName: string } | null;
  // Mobile-submitted evidence + keyed info (from the mobile breakdown/accident form).
  mobilePhotos?: { id: string; url: string }[];
  mobileReport?: {
    callerName: string;
    callerPhone: string;
    breakdownDetails: string;
    remarks: string | null;
    workshop: string | null;
    towingVendor: string | null;
    towPhone: string | null;
    jobType: string;
    submittedAt: string;
  } | null;
  /** Source detailing job for accident cases replicated from a FAILED
   *  workshop visit — rendered read-only with an editable Workshop & Job
   *  Scope. */
  sourceJob?: SourceJob | null;
}

interface SourceJob {
  id: string;
  detailId: string | null;
  jobType: string | null;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  address: string | null;
  customerName: string | null;
  contactNumber: string | null;
  company: string | null;
  jobPic: string | null;
  jobTime: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel: string | null;
  remarks: string | null;
  workshopScopes: string | null;
  status: string | null;
}

/** Read-only field for the replicated job panel. */
function ReadField({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <p className="label-th">{label}</p>
      <p className="mt-0.5 min-h-[20px] text-xs text-neutral-700">{value?.trim() || '—'}</p>
    </div>
  );
}

/**
 * Job Details panel for an accident case replicated from a FAILED detailing
 * visit — mirrors the planner's expanded job card: every field read-only,
 * only Workshop & Job Scope editable (writes back to the SOURCE detailing
 * job so the planner and mobile stay in sync).
 */
function SourceJobPanel({ job, onScopesSaved, onSendJob, onReadyToReturn }: {
  job: SourceJob;
  onScopesSaved: () => void;
  /** CCR button per workshop pair — same handoff as the planner. */
  onSendJob: (pair: WorkshopScopePair, index: number) => void;
  /** RTR button — flips the source job to READY_RETURN. */
  onReadyToReturn: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  // Scope edits PATCH /api/detailing, so the permission module is 'detailing'
  // (not recoveries) — mirror the command-center gating.
  const editableFields = useEditableFields('detailing');
  const bodyId = `source-job-${job.id}`;
  return (
    <div className="mt-3 rounded-lg border border-neutral-200 overflow-hidden">
      <div className={`bg-neutral-50 px-4 py-2 ${collapsed ? '' : 'border-b border-neutral-200'}`}>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          className="interactive flex min-w-0 items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
        >
          <svg className={`size-3 shrink-0 text-neutral-400 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          <h4 className="text-xs font-semibold text-charcoal">Job Details</h4>
          {job.detailId && (
            <span className="font-mono text-[11px] font-semibold tracking-wider text-neutral-500">· {job.detailId}</span>
          )}
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-label text-amber-800">
            Replicated from planner
          </span>
        </button>
      </div>
      {!collapsed && (
        <div id={bodyId} className="px-4 py-3">
          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            <ReadField label="Job Type" value={job.jobType} />
            <ReadField label="Customer Name" value={job.customerName} />
            <ReadField label="Customer Contact" value={job.contactNumber} />
            <ReadField label="Company" value={job.company} />
            <ReadField label="Vehicle Model" value={job.vehicleModel} />
            <ReadField label="Job Time" value={job.jobTime} />
            <ReadField label="CCE" value={job.jobPic} />
            <ReadField label="Repl. Vehicle" value={job.replacementVehicle} />
            <ReadField label="Repl. Model" value={job.replacementVehicleModel} />
            <div className="sm:col-span-2 lg:col-span-3">
              <ReadField label="Address" value={job.address} />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <ReadField label="Remarks" value={job.remarks} />
            </div>
          </div>
          <div className="mt-3">
            <p className="label-th mb-1.5">Workshop &amp; Job Scope</p>
            <WorkshopScopeEditor
              key={`${job.id}-${workshopScopesKey(job.workshopScopes)}`}
              jobId={job.id}
              pairs={job.workshopScopes}
              legacyWorkshop=""
              legacyScope=""
              canEditScopes={editableFields === null || editableFields.has('workshopScopes')}
              onSendJob={onSendJob}
              onReadyToReturn={onReadyToReturn}
              onSave={async (id, key, value) => {
                try {
                  const res = await fetch('/api/detailing', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id, [key]: value }),
                  });
                  if (!res.ok) throw new Error(`HTTP ${res.status}`);
                  onScopesSaved();
                } catch (err) {
                  console.error('[recoveries] workshop scope save failed:', err);
                }
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/** CCR/SRT Progress — collapsible runner-link + mobile-dispatch feed for a
 *  breakdown case; same RunnerTimeline as the planner's job detail
 *  (/api/runner/tokens matches on the case id). Collapsed by default. */
function CaseRunnerProgress({ caseId }: { caseId: string }) {
  const [collapsed, setCollapsed] = useState(true);
  const bodyId = `case-runner-progress-${caseId}`;
  return (
    <div className="mt-3 rounded-lg border border-neutral-200 overflow-hidden">
      <div className={`bg-neutral-50 px-4 py-2 ${collapsed ? '' : 'border-b border-neutral-200'}`}>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          className="interactive flex min-w-0 items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
        >
          <svg className={`size-3 shrink-0 text-neutral-400 transition-transform ${collapsed ? '' : 'rotate-90'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
          </svg>
          <h4 className="text-xs font-semibold text-charcoal">CCR/SRT Progress</h4>
        </button>
      </div>
      {!collapsed && (
        <div id={bodyId} className="px-4 py-3">
          {/* Breakdown cases carry no workshop pairs — ScopeProgress falls
              back to the raw runner timeline. */}
          <ScopeProgress jobId={caseId} />
        </div>
      )}
    </div>
  );
}

function timeAgo(minutes: number): string {
  if (minutes < 60) return `${minutes}m ago`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m ago`;
}

// react-doctor-disable-next-line react-doctor/no-giant-component -- recoveries hub coordinates many sibling modals; sub-modals already extracted, page is orchestration layer
// react-doctor-disable-next-line react-doctor/prefer-useReducer -- the useStates are independent modal prompts (each modal has its own open/data state); reducer would force union types per modal
export default function RecoveriesPage() {
  // TODO: refactor to useReducer (16 useState — large page mixing modal prompts + case form fields)
  const [showReport, setShowReport] = useState(false);
  // Recovery/Breakdown quick-create — same CreateJobModal flow as the planner
  // (Breakdown slot locked, CCR/SRT Job PIC), moved here so Recoveries owns it.
  const [showAddBreakdown, setShowAddBreakdown] = useState(false);
  // CCR handoff from a replicated job's Workshop & Job Scope row — mirrors the
  // planner's send flow; the assignment writes back to the SOURCE detailing job.
  const [sendTarget, setSendTarget] = useState<{
    job: SourceJob;
    pairIndex: number;
    currentCcr: string | null;
  } | null>(null);
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [summary, setSummary] = useState('');
  const [severity, setSeverity] = useState('NORMAL');
  const [location, setLocation] = useState('');
  const [towRequired, setTowRequired] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [towVendor, setTowVendor] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupWarn, setLookupWarn] = useState('');
  const queryClient = useQueryClient();
  const recVehicleId = useId();
  const recSeverityId = useId();
  const recLocationId = useId();
  const recTowVendorId = useId();
  const recSummaryId = useId();
  const recCustomerNameId = useId();
  const recCustomerPhoneId = useId();
  const recTowRequiredId = useId();

  const { data, isLoading } = useQuery<{ success: boolean; data: BreakdownCase[] }>({
    queryKey: ['breakdowns'],
    queryFn: async () => {
      const res = await fetch('/api/breakdowns?includeResolved=true');
      if (!res.ok) throw new Error(`Failed to load breakdowns (HTTP ${res.status})`);
      return res.json();
    },
    refetchInterval: 15_000,
  });

  // Auto-populate Customer Name from /api/fleet/vehicle-lookup when plate changes.
  // react-doctor-disable-next-line react-doctor/no-fetch-in-effect, react-doctor/nextjs-no-client-fetch-for-server-data, react-doctor/no-cascading-set-state -- debounced user-typing lookup with cancellation; not a one-shot mount or server-renderable page-load fetch
  useEffect(() => {
    if (!showReport) return;
    const vn = vehicleNumber.trim();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- debounced lookup; clears flags when the user empties the input
    if (!vn) { setLookupWarn(''); setLookupLoading(false); return; }
    let cancelled = false;
    setLookupLoading(true);
    setLookupWarn('');
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/fleet/vehicle-lookup?vehicleNumber=${encodeURIComponent(vn)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (cancelled) return;
        if (json?.success && json.data?.customer) {
          setCustomerName(json.data.customer);
        } else {
          setLookupWarn('No customer found — you can enter manually.');
        }
      } catch {
        if (!cancelled) setLookupWarn('Lookup failed — enter manually.');
      } finally {
        if (!cancelled) setLookupLoading(false);
      }
    }, 400);
    return () => { cancelled = true; clearTimeout(t); setLookupLoading(false); };
  }, [vehicleNumber, showReport]);

  const reportMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await fetch('/api/breakdowns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      setShowReport(false);
      setVehicleNumber(''); setSummary(''); setSeverity('NORMAL'); setLocation('');
      setTowRequired(false); setCustomerName(''); setCustomerPhone(''); setTowVendor('');
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Record<string, unknown> }) => {
      const res = await fetch(`/api/breakdowns/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!res.ok) { const err = await res.json(); throw new Error(err.error); }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['fleet'] });
    },
  });

  const cases = data?.data ?? [];
  const openCases = cases.filter((c) => c.status === 'OPEN');
  const resolvedCases = cases.filter((c) => c.status === 'RESOLVED');

  // PATCH a field on the SOURCE detailing job (CCR assignment / RTR) and
  // refresh the case list — same endpoint and contract as the planner.
  async function saveJobField(id: string, key: string, value: string) {
    try {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, [key]: value }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || `HTTP ${res.status}`);
      }
      queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
    } catch (err) {
      console.error('[recoveries] source-job save failed:', err);
      window.alert(err instanceof Error ? err.message : 'Save failed');
    }
  }

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        eyebrow="Recoveries"
        title="Breakdown & Recovery"
        description={`${openCases.length} open cases • 15s auto-refresh`}
        actions={
          <>
            <ExportButton items={[{ type: 'recovery', label: 'Recovery Report' }]} />
            <button
              type="button"
              onClick={() => setShowAddBreakdown(true)}
              title="Add a Recovery/Breakdown job — goes onto the planner's Breakdown slot and opens a case here"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-red-300 bg-red-50 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors"
            >
              <span className="size-1.5 rounded-full bg-red-600" aria-hidden />
              Recovery/Breakdown
            </button>
            <Button
              variant="destructive"
              onClick={() => setShowReport(true)}
              icon={
                <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              }
            >
              Report Breakdown
            </Button>
          </>
        }
      />

      {/* Report Form */}
      {showReport && (
        <div className="card border-red-200 bg-red-50/30 p-5">
          <h3 className="text-sm font-semibold text-red-700">Report New Breakdown</h3>
          {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form; TanStack Query mutation, no SSR form submission */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              reportMutation.mutate({
                vehicleNumber, summary, severity, location: location || undefined,
                towRequired, customerName: customerName || undefined,
                customerPhone: customerPhone || undefined, towVendor: towVendor || undefined,
              });
            }}
            className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div>
              <Input id={recVehicleId} label="Vehicle Plate" required type="text" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} placeholder="e.g. SNU8247B" />
              {lookupLoading && <p className="mt-1 text-xs text-neutral-500 flex items-center gap-1"><Spinner size="sm" className="size-3" /> Looking up…</p>}
            </div>
            <Select id={recSeverityId} label="Severity" value={severity} onChange={(e) => setSeverity(e.target.value)} options={[{ label: 'Normal', value: 'NORMAL' }, { label: 'High', value: 'HIGH' }, { label: 'Critical', value: 'CRITICAL' }]} />
            <Input id={recLocationId} label="Location" type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Tuas Checkpoint" />
            <Input id={recTowVendorId} label="Tow Vendor" type="text" value={towVendor} onChange={(e) => setTowVendor(e.target.value)} placeholder="e.g. Fast Tow" />
            <div className="sm:col-span-2">
              <Input id={recSummaryId} label="What Happened?" required type="text" value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Brief description of the breakdown" />
            </div>
            <div>
              <Input id={recCustomerNameId} label="Customer Name" type="text" value={customerName} readOnly placeholder={vehicleNumber ? 'Auto-populated from plate' : 'Enter vehicle plate first'} />
              {lookupWarn && <p className="mt-1 text-xs text-amber-600">{lookupWarn}</p>}
            </div>
            <Input id={recCustomerPhoneId} label="Customer Phone" type="text" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="e.g. 91234567" />
            <div className="sm:col-span-2 flex items-center gap-4">
              <label htmlFor={recTowRequiredId} className="min-h-[44px] flex items-center gap-3 cursor-pointer text-sm font-medium text-neutral-700 select-none">
                <input id={recTowRequiredId} type="checkbox" checked={towRequired} onChange={(e) => setTowRequired(e.target.checked)} className="size-5 rounded border-neutral-300 accent-charcoal cursor-pointer" />
                Tow required
              </label>
            </div>
            <div className="sm:col-span-2 flex gap-2">
              <Button type="submit" variant="destructive" disabled={reportMutation.isPending}>
                {reportMutation.isPending ? 'Reporting...' : 'Report Breakdown'}
              </Button>
              <Button variant="outline" onClick={() => setShowReport(false)}>Cancel</Button>
            </div>
            {reportMutation.isError && <p className="col-span-4 text-xs text-red-500">{reportMutation.error.message}</p>}
          </form>
        </div>
      )}

      {/* Open Cases */}
      <div className="space-y-3">
        {isLoading ? (
          <div className="flex items-center justify-center py-20"><Spinner /></div>
        ) : openCases.length === 0 ? (
          <EmptyState
            tone="success"
            icon={
              <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            }
            title="All clear"
            description={<>No active recovery cases. {resolvedCases.length > 0 && `${resolvedCases.length} resolved today.`}</>}
            action={
              <Button variant="outline" onClick={() => setShowReport(true)}>
                Report Breakdown
              </Button>
            }
          />
        ) : (
          openCases.map((c) => (
            <div key={c.id} className={`card p-5 ${c.urgency === 'URGENT' ? 'border-red-200 bg-red-50/20' : ''}`}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-base font-semibold text-charcoal">{c.vehicle.vehicleNumber}</span>
                    <StatusBadge status={c.severity} size="sm" />
                    {c.urgency === 'URGENT' && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">URGENT</span>}
                    {c.towRequired && <span className="rounded-full bg-neutral-800 px-2 py-0.5 text-xs font-semibold text-white">TOW</span>}
                    {c.recoveryStatus && (
                      <StatusBadge status={c.recoveryStatus} size="sm" />
                    )}
                  </div>
                  <p className="mt-1 text-sm text-neutral-600">{c.summary}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
                    {c.assignedToUser && <span className="font-semibold text-charcoal">PIC: {c.assignedToUser.fullName}</span>}
                    {c.assignedCce && <span className="font-semibold text-primary-accessible">CCE: {c.assignedCce}</span>}
                    {!c.assignedToUser && !c.assignedCce && c.vehicle.cceOwner && <span>CCE: {c.vehicle.cceOwner}</span>}
                    {c.location && <span>Location: {c.location}</span>}
                    {c.customerName && <span>Customer: {c.customerName}</span>}
                    {c.towVendor && <span>Tow: {c.towVendor}</span>}
                    {c.recoveryTeam && <span>Team: {c.recoveryTeam}</span>}
                    {c.onsiteVendor && <span>Vendor: {c.onsiteVendor}</span>}
                    <span className="text-neutral-400">{timeAgo(c.minutesSinceReport)}</span>
                  </div>
                </div>

                {/* Dispatch / Send Runner Link removed — the CCR handoff now
                    runs through the replicated job's Workshop & Job Scope rows
                    below, same as the planner. */}
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="compact"
                    variant="danger"
                    loading={updateMutation.isPending && updateMutation.variables?.id === c.id}
                    onClick={() => {
                      if (window.confirm(`Close the case for ${c.vehicle.vehicleNumber}? It moves to Resolved.`)) {
                        updateMutation.mutate({ id: c.id, payload: { status: 'RESOLVED' } });
                      }
                    }}
                    aria-label={`Close case for ${c.vehicle.vehicleNumber}`}
                  >
                    Close Case
                  </Button>
                </div>
              </div>

              {/* Photo upload for evidence */}
              <div className="mt-3 flex flex-wrap gap-2 border-t border-neutral-100 pt-3">
                <a
                  href={`/api/vouchers/${c.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs font-medium text-charcoal hover:bg-neutral-50"
                >
                  <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                  </svg>
                  Exchange Voucher
                </a>
              </div>

              {c.mobileReport && (
                <div className="mt-3 rounded-lg border border-amber-100 bg-amber-50/40 px-3 py-2">
                  <p className="label-th mb-1 text-amber-700">Mobile report</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-600">
                    <span className="font-medium text-charcoal">{c.mobileReport.jobType}</span>
                    {c.mobileReport.callerName && (
                      <span>Caller: {c.mobileReport.callerName}{c.mobileReport.callerPhone ? ` · ${c.mobileReport.callerPhone}` : ''}</span>
                    )}
                    {c.mobileReport.workshop && <span>Workshop: {c.mobileReport.workshop}</span>}
                    {c.mobileReport.towingVendor && (
                      <span>Tow: {c.mobileReport.towingVendor}{c.mobileReport.towPhone ? ` (${c.mobileReport.towPhone})` : ''}</span>
                    )}
                  </div>
                  {c.mobileReport.breakdownDetails && (
                    <p className="mt-1 text-xs text-neutral-600">{c.mobileReport.breakdownDetails}</p>
                  )}
                  {c.mobileReport.remarks && (
                    <p className="mt-0.5 text-xs text-neutral-500">Remarks: {c.mobileReport.remarks}</p>
                  )}
                </div>
              )}

              {/* Replicated-from-planner accident case — source job details,
                  read-only except Workshop & Job Scope. */}
              {c.sourceJob && (
                <SourceJobPanel
                  job={c.sourceJob}
                  onScopesSaved={() => queryClient.invalidateQueries({ queryKey: ['breakdowns'] })}
                  onSendJob={(pair, index) =>
                    setSendTarget({ job: c.sourceJob!, pairIndex: index, currentCcr: pair.ccr ?? null })
                  }
                  onReadyToReturn={() => void saveJobField(c.sourceJob!.id, 'status', 'READY_RETURN')}
                />
              )}

              {/* CCR/SRT Progress — runner links + mobile dispatches for this
                  case (same feed as the planner's job detail). */}
              <CaseRunnerProgress caseId={c.id} />

              <div className="mt-3 border-t border-neutral-100 pt-3">
                <p className="label-th mb-2">Evidence Photos</p>
                {c.mobilePhotos && c.mobilePhotos.length > 0 && (
                  <div className="mb-2">
                    <p className="mb-1 text-xs text-neutral-400">From mobile app — tap to enlarge</p>
                    <div className="flex flex-wrap gap-2">
                      {c.mobilePhotos.map((p) => (
                        <a
                          key={p.id}
                          href={p.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block size-20 overflow-hidden rounded-lg border border-neutral-200 hover:ring-2 hover:ring-primary"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- user-uploaded evidence served from /public/uploads; next/image adds no value for thumbnails */}
                          <img src={p.url} alt="Mobile evidence" className="size-full object-cover" loading="lazy" /> {/* react-doctor-disable-line react-doctor/nextjs-no-img-element -- user-uploaded evidence thumbnail from /public/uploads; fixed-size, no responsive srcset needed */}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
                <PhotoUpload
                  breakdownCaseId={c.id}
                  vehicleId={c.vehicleId}
                  category="breakdown"
                  invalidateKeys={[['breakdowns']]}
                />
              </div>
            </div>
          ))
        )}
      </div>

      {/* Resolved (collapsed) */}
      {resolvedCases.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-sm font-semibold text-neutral-400 hover:text-neutral-600">
            {resolvedCases.length} resolved cases
          </summary>
          <div className="mt-3 space-y-2">
            {resolvedCases.slice(0, 20).map((c) => (
              <div key={c.id} className="card flex items-center gap-4 p-4 opacity-70">
                <span className="font-semibold text-charcoal text-sm">{c.vehicle.vehicleNumber}</span>
                <span className="text-xs text-neutral-500 truncate flex-1">{c.summary}</span>
                {c.mobilePhotos && c.mobilePhotos.length > 0 && (
                  <div className="flex items-center gap-1">
                    {c.mobilePhotos.slice(0, 4).map((p) => (
                      <a
                        key={p.id}
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block size-9 overflow-hidden rounded border border-neutral-200 hover:ring-2 hover:ring-primary"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- evidence thumbnail served from /public/uploads */}
                        <img src={p.url} alt="Mobile evidence" className="size-full object-cover" loading="lazy" /> {/* react-doctor-disable-line react-doctor/nextjs-no-img-element -- user-uploaded evidence thumbnail from /public/uploads; fixed-size, no responsive srcset needed */}
                      </a>
                    ))}
                    {c.mobilePhotos.length > 4 && (
                      <span className="text-xs text-neutral-400">+{c.mobilePhotos.length - 4}</span>
                    )}
                  </div>
                )}
                <StatusBadge status={c.severity} size="sm" />
                <StatusBadge status="RESOLVED" size="sm" />
                {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                <span className="text-xs text-neutral-400" suppressHydrationWarning>{c.resolvedAt ? new Date(c.resolvedAt).toLocaleDateString('en-SG', { timeZone: 'Asia/Singapore' }) : ''}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Recovery/Breakdown quick-create — planner CreateJobModal, Breakdown
          slot locked; the POST replicates the job into a case on this page. */}
      {showAddBreakdown && (
        <CreateJobModal
          date={todaySg()}
          pics={[]}
          breakdownFlow
          onClose={() => setShowAddBreakdown(false)}
          onCreated={() => {
            setShowAddBreakdown(false);
            queryClient.invalidateQueries({ queryKey: ['breakdowns'] });
            queryClient.invalidateQueries({ queryKey: ['breakdowns-open'] });
            queryClient.invalidateQueries({ queryKey: ['detailing'] });
          }}
        />
      )}

      {/* CCR handoff for a replicated job's workshop pair — mirrors the
          planner's SendToRunnerModal flow, writing the assignment back into
          the source job's workshop_scopes. */}
      {sendTarget && (() => {
        const { job: sj, pairIndex, currentCcr } = sendTarget;
        const pair = normalizeWorkshopScopes(sj.workshopScopes)[pairIndex];
        return (
          <SendToRunnerModal
            jobId={sj.id}
            vehicleNumber={sj.vehicleNumber}
            defaultName={currentCcr || sj.jobPic}
            defaultPhone={sj.contactNumber}
            defaultTimeSlot="Breakdown"
            defaultAddress={sj.address}
            company={sj.company}
            jobScope={pair ? [pair.workshop, pair.scope].filter(Boolean).join(' — ') : null}
            onClose={() => setSendTarget(null)}
            onAssigned={(runnerName, runnerEmail) => {
              // Snapshot-based write — acceptable here: the 15s case poll
              // keeps sourceJob fresh and pair edits on this page are rare.
              const pairs = normalizeWorkshopScopes(sj.workshopScopes).map((p) => ({ ...p }));
              const base = pairs[pairIndex];
              if (!base) return;
              // Fresh assignment resets the pair's live state; only the
              // failure history carries over (same rule as the planner).
              pairs[pairIndex] = {
                workshop: base.workshop,
                scope: base.scope,
                ...(base.seq ? { seq: base.seq } : {}),
                ccr: runnerName,
                ...(runnerEmail ? { ccrEmail: runnerEmail } : {}),
                ...(base.failures?.length ? { failures: base.failures } : {}),
                dispatchedAt: new Date().toISOString(),
              };
              const [assigned] = pairs.splice(pairIndex, 1);
              pairs.unshift(assigned);
              void saveJobField(sj.id, 'workshopScopes', JSON.stringify(pairs));
            }}
          />
        );
      })()}
    </div>
  );
}
