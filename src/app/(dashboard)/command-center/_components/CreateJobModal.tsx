'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import DispatchModal from '@/components/fleet/DispatchModal';
import AssignReplacementModal from './AssignReplacementModal';
import { SLOT_META, STATUS_OPTIONS } from '../_lib/constants';
import { useCurrentUserName } from '../_lib/useCurrentUserName';

interface CreateJobModalProps {
  date: string;
  pics: string[];
  onClose: () => void;
  onCreated: () => void;
  initialSlot?: string;
  /** Preset for the Job Type field (Recovery / Non-Recovery quick-add buttons). */
  initialJobType?: string;
  /** Recovery / Non-Recovery flow: hide the Schedule section — after the form,
   *  the URGENT / NON-URGENT picker decides slot (urgent → nearest slot,
   *  non-urgent → Wait List). */
  urgencyFlow?: boolean;
}

/** Nearest assignable detailing slot by wall clock — matches server cutoffs. */
function pickUrgentSlot(now: Date = new Date()): string {
  const mins = now.getHours() * 60 + now.getMinutes();
  if (mins < 11 * 60) return '0930';
  if (mins < 14 * 60) return '1130';
  if (mins < 15 * 60) return '1330';
  return 'WAITLIST';
}

// Hoisted: static asterisk used to mark required form fields.
const REQ_MARK = <span className="text-red-500" aria-hidden="true">*</span>;

/** Fleet servicing/compliance snapshot shown beside the form after plate lookup. */
interface FleetInfo {
  intervalMonths: string | null;
  intervalKm: string | null;
  nextServicingDate: string | null;
  dueMonth: string | null;
  dueYear: string | null;
  ltaOpenDate: string | null;
  ltaDueDate: string | null;
  vepInstall: string | null;
  obuNumber: string | null;
  regDate: string | null;
  avpDueDate: string | null;
  dpsFmp: string | null;
  workshop: string | null;
  lastServicingDate: string | null;
  lastServicingMileage: string | null;
  nextServicingMileage: string | null;
  servicingAppBooked: string | null;
  warrantyRemarks: string | null;
  vehicleRecall: string | null;
  noReplClause: string | null;
  recallCampaign: string | null;
  dateOfRecall: string | null;
  picContract: string | null;
  company: string | null;
}

/** Render an ISO-ish date as en-SG, pass anything else through untouched. */
function fmtMaybeDate(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

function InfoRow({ label, value, wrap = false }: { label: string; value: string; wrap?: boolean }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-label text-neutral-400">{label}</p>
      <p className={`mt-0.5 text-xs font-semibold text-charcoal${wrap ? ' whitespace-pre-wrap break-words' : ''}`}>{value}</p>
    </div>
  );
}

/** Full-form modal for adding a detailing job, used by the toolbar Add Job button. */
// react-doctor-disable-next-line react-doctor/no-giant-component -- cohesive job-creation modal; all fields share form/submit state and validation
export default function CreateJobModal({ date, pics: _pics, onClose, onCreated, initialSlot, initialJobType, urgencyFlow = false }: CreateJobModalProps) {
  useLockBodyScroll();
  const currentUserName = useCurrentUserName();
  const [form, setForm] = useState<Record<string, string>>({
    ...(initialJobType ? { jobType: initialJobType } : {}),
    timeSlot: initialSlot || '0930',
    status: 'PENDING',
    date,
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [pickingUrgency, setPickingUrgency] = useState(false);
  // Workshop + Job Scope pairs — serialized to workshop_scopes on create; the
  // API mirrors the legacy job_scope / send_to_workshop columns.
  const [scopePairs, setScopePairs] = useState<{ workshop: string; scope: string }[]>([{ workshop: '', scope: '' }]);
  const backdropRef = useRef<HTMLDivElement>(null);

  // CCE (job PIC): the vehicle's Fleet CCE wins (filled by the plate lookup
  // into form.jobPic); the logged-in user is the fallback for plates without
  // a fleet record.
  const jobPic = form.jobPic?.trim() || currentUserName;

  const set = (key: string, val: string) => setForm((f) => ({ ...f, [key]: val }));
  const [lookupState, setLookupState] = useState<'idle' | 'loading' | 'hit' | 'miss'>('idle');
  const [fleetInfo, setFleetInfo] = useState<FleetInfo | null>(null);
  const [assigningReplacement, setAssigningReplacement] = useState(false);

  // Fleet autofill: on leaving the plate field, pull the vehicle's fleet
  // record and populate empty fields (never clobbers what the user typed).
  async function lookupVehicle(plateRaw: string) {
    const plate = plateRaw.trim().toUpperCase();
    if (!plate) return;
    setLookupState('loading');
    try {
      const res = await fetch(`/api/detailing/vehicle-lookup?plate=${encodeURIComponent(plate)}`);
      if (!res.ok) { setLookupState('miss'); setFleetInfo(null); return; }
      const json = await res.json();
      if (!json.success || !json.data) { setLookupState('miss'); setFleetInfo(null); return; }
      const d = json.data as { vehicleModel: string | null; company: string | null; cce: string | null } & FleetInfo;
      setFleetInfo(d);
      setForm((f) => ({
        ...f,
        ...(d.vehicleModel && !f.vehicleModel?.trim() ? { vehicleModel: d.vehicleModel } : {}),
        ...(d.company && !f.company?.trim() ? { company: d.company } : {}),
        ...(d.cce ? { jobPic: d.cce } : {}),
      }));
      setLookupState('hit');
    } catch {
      setLookupState('miss');
    }
  }
  const inputCls = "h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none";
  const labelCls = "label-th mb-1 block";
  const textareaCls = "w-full rounded-lg border border-neutral-200 px-3 py-2 text-xs focus:border-charcoal focus:outline-none resize-y";
  const cardCls = "rounded-2xl border border-[#E8E0D8] bg-white p-5";
  const reqMark = REQ_MARK;

  // Submit gate — required fields must be non-empty before the primary
  // button enables. Keeps the happy path scannable without a ValidationMessage
  // primitive in this pass.
  const hasScope = scopePairs.some((p) => p.scope.trim() || p.workshop.trim());
  const requiredReady =
    Boolean(form.vehicleNumber?.trim()) &&
    hasScope &&
    (urgencyFlow || (Boolean(form.date?.trim()) && Boolean(form.timeSlot?.trim())));

  async function createJob(overrides: Record<string, string> = {}) {
    setSubmitting(true);
    setError('');
    try {
      // Preserve original payload contract — form.date wins, parent `date`
      // prop is the fallback for older call sites. jobPic is only included
      // once the current user's name has resolved (matches prior behavior).
      const cleanPairs: { workshop: string; scope: string }[] = [];
      for (const p of scopePairs) {
        const workshop = p.workshop.trim();
        const scope = p.scope.trim();
        if (workshop || scope) cleanPairs.push({ workshop, scope });
      }
      const payload = {
        ...form,
        ...(jobPic ? { jobPic } : {}),
        workshopScopes: JSON.stringify(cleanPairs),
        jobScope: cleanPairs.flatMap((p) => (p.scope ? [p.scope] : [])).join(' · '),
        // A hand-typed Send to Workshop wins over the pairs mirror.
        sendToWorkshop: form.sendToWorkshop?.trim()
          ? form.sendToWorkshop
          : cleanPairs.flatMap((p) => (p.workshop ? [p.workshop] : [])).join(' · '),
        date: form.date || date,
        ...overrides,
      };
      const res = await fetch('/api/detailing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error || 'Failed'); }
      onCreated();
    } catch (err) {
      setPickingUrgency(false);
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.vehicleNumber) { setError('Vehicle number required'); return; }
    if (!hasScope) { setError('Job scope required'); return; }
    if (urgencyFlow) {
      // Placement is decided by the urgency picker, not the form.
      setPickingUrgency(true);
      return;
    }
    await createJob();
  }

  function handleUrgencyPick(urgency: 'URGENT' | 'NON_URGENT') {
    const today = new Date().toISOString().slice(0, 10);
    void createJob({
      timeSlot: urgency === 'URGENT' ? pickUrgentSlot() : 'WAITLIST',
      date: today,
    });
  }

  const headerDate = new Date(((form.date || date) + 'T00:00:00')).toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4"
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- mobile bottom-sheet (items-end) + top-aligned desktop scroll container with sticky header/footer rely on this custom overlay; a native <dialog> would need UA-style resets that risk regressing the tuned layout; matches the suppressed Dialog primitive's rationale
      role="dialog"
      aria-modal="true"
      aria-label="Add new detailing job"
    >
      <div className={`w-full ${fleetInfo ? 'max-w-5xl' : 'max-w-2xl'} bg-white shadow-2xl animate-fade-in rounded-t-2xl sm:rounded-xl sm:mx-4 sm:mb-8 flex flex-col max-h-[90vh] overflow-hidden`}>
        {/* Mobile bottom-sheet grabber */}
        <div className="sm:hidden flex justify-center pt-2 pb-1 shrink-0">
          <span className="block h-1 w-10 rounded-full bg-neutral-300" />
        </div>

        {/* Sticky header — mirrors the RunnerClaimsTab Dialog header pattern */}
        <div className="flex items-center justify-between border-b border-neutral-100 px-4 sm:px-6 py-3 sm:py-4 sticky top-0 bg-white z-10 shrink-0">
          <h2 className="text-base sm:text-lg font-semibold text-charcoal truncate pr-2">
            Add New Job: {headerDate}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="size-9 shrink-0 flex items-center justify-center rounded-lg hover:bg-neutral-100 text-neutral-400"
          >
            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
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
          <div className="max-h-[80dvh] overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 sm:py-5 bg-[#FAF8F5]">
          <div className="flex items-start gap-4">

          {/* Contract & Recall — key fleet-record facts in a left rail,
              mirroring the servicing/compliance rail on the right. */}
          {fleetInfo && (
            <aside className="sticky top-0 hidden max-h-[80dvh] w-56 shrink-0 self-start overflow-y-auto overscroll-contain md:block">
              <section className={cardCls} aria-labelledby="sec-contract-recall">
                <p className="crm-caption">Fleet Record</p>
                <h3 id="sec-contract-recall" className="crm-heading mt-1">Contract &amp; Recall</h3>
                <div className="mt-4 space-y-3">
                  <InfoRow label="Customer Name" value={fleetInfo.company || '—'} wrap />
                  <InfoRow label="PIC Contract (Ops Remarks)" value={fleetInfo.picContract || '—'} wrap />
                  <InfoRow label="Vehicle Recall" value={fleetInfo.vehicleRecall || '—'} wrap />
                  <InfoRow label="No Repl/C&D/Termination Clause" value={fleetInfo.noReplClause || '—'} wrap />
                </div>
              </section>
            </aside>
          )}

          <div className="min-w-0 flex-1 space-y-4">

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
                    onBlur={(e) => lookupVehicle(e.target.value)}
                    placeholder="e.g. SNU8247B"
                    className={inputCls}
                    required
                    aria-required="true"
                  />
                  {lookupState === 'loading' && <p className="mt-1 text-[11px] text-neutral-400">Looking up fleet record…</p>}
                  {lookupState === 'hit' && <p className="mt-1 text-[11px] text-emerald-600">Fleet record found — details filled in.</p>}
                  {lookupState === 'miss' && <p className="mt-1 text-[11px] text-neutral-400">No fleet record for this plate.</p>}
                </div>
                <div>
                  <label className={labelCls} htmlFor="cj-vehicleModel">Vehicle Model</label>
                  <input id="cj-vehicleModel" value={form.vehicleModel || ''} onChange={(e) => set('vehicleModel', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <span className={labelCls} id="cj-replacementDecision-label">Repl. Vehicle</span>
                  {/* Yes/No decision — same logic as the planner's REPL. VEHICLE
                      column: Yes = replacement needed → Assign button opens the
                      pool picker (fleet-level assign, job mirrors it on create);
                      No = no replacement. Click the active side again to unset. */}
                  {form.replacementVehicle ? (
                    <div className="flex h-9 items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-primary)]/15 px-3 py-1.5 text-xs font-bold text-charcoal">
                        <svg className="size-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                        </svg>
                        {form.replacementVehicle}
                      </span>
                      <span className="text-[11px] text-neutral-400">assigned</span>
                    </div>
                  ) : (
                    <div className="flex h-9 items-center gap-2">
                      <div
                        role="group"
                        aria-labelledby="cj-replacementDecision-label"
                        className="inline-flex h-full overflow-hidden rounded-lg border border-neutral-200"
                      >
                        <button
                          type="button"
                          onClick={() => set('replacementDecision', form.replacementDecision === 'NEEDED' ? '' : 'NEEDED')}
                          aria-pressed={form.replacementDecision === 'NEEDED'}
                          title="Replacement vehicle needed"
                          className={`interactive inline-flex items-center px-4 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]/40 ${form.replacementDecision === 'NEEDED' ? 'bg-[var(--color-primary)] text-black' : 'text-neutral-700 hover:bg-neutral-50'}`}
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => set('replacementDecision', form.replacementDecision === 'NONE' ? '' : 'NONE')}
                          aria-pressed={form.replacementDecision === 'NONE'}
                          title="No replacement needed"
                          className={`interactive inline-flex items-center border-l border-neutral-200 px-4 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-charcoal ${form.replacementDecision === 'NONE' ? 'bg-charcoal text-white' : 'text-neutral-700 hover:bg-neutral-50'}`}
                        >
                          No
                        </button>
                      </div>
                      {form.replacementDecision === 'NEEDED' && (
                        <button
                          type="button"
                          onClick={() => setAssigningReplacement(true)}
                          disabled={!form.vehicleNumber?.trim()}
                          title={form.vehicleNumber?.trim() ? 'Assign replacement vehicle' : 'Enter the vehicle number first'}
                          className="interactive inline-flex h-6 items-center gap-1 rounded-md bg-[var(--color-primary)] px-2 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
                        >
                          <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                          </svg>
                          Assign
                        </button>
                      )}
                    </div>
                  )}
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
                  <label className={labelCls} htmlFor="cj-username">Customer Name (Driver)</label>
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
                  <span className={labelCls}>Workshop &amp; Job Scope {reqMark}</span>
                  <div className="space-y-1.5">
                    {scopePairs.map((r, i) => (
                      <div key={i} className="flex items-start gap-1.5"> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- rows are positional drafts with no stable identity; submit reads live state, not keys */}
                        <input
                          aria-label={`Workshop ${i + 1}`}
                          placeholder="Workshop"
                          value={r.workshop}
                          onChange={(e) => setScopePairs((prev) => prev.map((p, idx) => (idx === i ? { ...p, workshop: e.target.value } : p)))}
                          className="h-9 w-36 shrink-0 rounded-lg border border-neutral-200 bg-white px-3 text-xs focus:border-charcoal focus:outline-none"
                        />
                        <input
                          aria-label={`Job scope ${i + 1}`}
                          placeholder="Job scope"
                          value={r.scope}
                          onChange={(e) => setScopePairs((prev) => prev.map((p, idx) => (idx === i ? { ...p, scope: e.target.value } : p)))}
                          className="h-9 min-w-0 flex-1 rounded-lg border border-neutral-200 bg-white px-3 text-xs focus:border-charcoal focus:outline-none"
                        />
                        {scopePairs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setScopePairs((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev))}
                            title="Remove this workshop entry"
                            aria-label={`Remove workshop entry ${i + 1}`}
                            className="interactive mt-1.5 shrink-0 rounded p-1 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setScopePairs((prev) => (prev.length >= 10 ? prev : [...prev, { workshop: '', scope: '' }]))}
                      disabled={scopePairs.length >= 10}
                      className="interactive inline-flex items-center gap-1 rounded-md border border-dashed border-neutral-300 px-2 py-1 text-xs font-semibold text-neutral-500 hover:border-charcoal hover:text-charcoal disabled:opacity-40"
                    >
                      <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                      </svg>
                      Add workshop
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className={labelCls} htmlFor="cj-remarks">Remarks</label>
                  <textarea id="cj-remarks" value={form.remarks || ''} onChange={(e) => set('remarks', e.target.value)} rows={2} className={textareaCls} />
                </div>
              </div>
            </section>

            {/* ── Schedule — hidden in the Recovery/Non-Recovery flow: the
                URGENT / NON-URGENT picker decides placement instead. ── */}
            {!urgencyFlow && (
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
            )}

            {/* ── Assignment ── */}
            <section className={cardCls} aria-labelledby="sec-assignment">
              <p className="crm-caption">Section</p>
              <h3 id="sec-assignment" className="crm-heading mt-1">Assignment</h3>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls} htmlFor="cj-jobPic">CCE</label>
                  <input
                    id="cj-jobPic"
                    value={jobPic}
                    readOnly
                    className={`${inputCls} bg-neutral-50 text-neutral-600`}
                    placeholder="From Fleet CCE · falls back to your login"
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

          {/* Fleet servicing & compliance snapshot — read-only, appears once
              the plate lookup finds a fleet record. */}
          {fleetInfo && (
            <aside className="sticky top-0 hidden max-h-[80dvh] w-56 shrink-0 self-start overflow-y-auto overscroll-contain md:block">
              <div className={cardCls}>
                <p className="crm-caption">Fleet Record</p>
                <h3 className="crm-heading mt-1">{form.vehicleNumber}</h3>
                <div className="mt-4 space-y-3">
                  <InfoRow
                    label="Interval"
                    value={[
                      fleetInfo.intervalMonths ? `${fleetInfo.intervalMonths} mth` : null,
                      fleetInfo.intervalKm ? `${fleetInfo.intervalKm} km` : null,
                    ].filter(Boolean).join(' / ') || '—'}
                  />
                  <InfoRow label="Next SVC" value={fmtMaybeDate(fleetInfo.nextServicingDate)} />
                  <InfoRow
                    label="Due Month"
                    value={[fleetInfo.dueMonth, fleetInfo.dueYear].filter(Boolean).join(' ') || '—'}
                  />
                  <InfoRow label="LTA Open" value={fmtMaybeDate(fleetInfo.ltaOpenDate)} />
                  <InfoRow label="LTA Due" value={fmtMaybeDate(fleetInfo.ltaDueDate)} />
                  <InfoRow label="VEP Install" value={fleetInfo.vepInstall || '—'} />
                  <InfoRow label="OBU Number" value={fleetInfo.obuNumber || '—'} />
                  <InfoRow label="Reg Date" value={fmtMaybeDate(fleetInfo.regDate)} />
                  <InfoRow label="AVP Due" value={fmtMaybeDate(fleetInfo.avpDueDate)} />
                  <InfoRow label="DPS FMP" value={fleetInfo.dpsFmp || '—'} />
                  <InfoRow label="Workshop" value={fleetInfo.workshop || '—'} wrap />
                  <InfoRow label="Last SVC" value={fmtMaybeDate(fleetInfo.lastServicingDate)} />
                  <InfoRow label="Last SVC KM" value={fleetInfo.lastServicingMileage || '—'} />
                  <InfoRow label="Next SVC KM" value={fleetInfo.nextServicingMileage || '—'} />
                  <InfoRow label="SVC App Booked" value={fleetInfo.servicingAppBooked || '—'} wrap />
                  <InfoRow label="Warranty" value={fleetInfo.warrantyRemarks || '—'} wrap />
                  <InfoRow label="Recall Campaign" value={fleetInfo.recallCampaign || '—'} wrap />
                  <InfoRow label="Date of Recall" value={fmtMaybeDate(fleetInfo.dateOfRecall)} />
                </div>
              </div>
            </aside>
          )}
          </div>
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
              {submitting ? 'Creating…' : urgencyFlow ? 'Continue' : 'Create job'}
            </Button>
          </div>
        </form>
      </div>

      {/* Replacement picker — the planner's assign flow, reachable from the
          Yes/Assign toggle before the job exists. The fleet-level assign runs
          immediately; the plate/model/location land in the form so the created
          job mirrors them (the API's job-sync finds no job yet). */}
      {assigningReplacement && (
        <AssignReplacementModal
          sourceVehicleNumber={(form.vehicleNumber || '').trim()}
          onClose={() => setAssigningReplacement(false)}
          onAssigned={(plate, details) => {
            setForm((f) => ({
              ...f,
              replacementVehicle: plate,
              ...(details?.makeModel && !f.replacementVehicleModel?.trim() ? { replacementVehicleModel: details.makeModel } : {}),
              ...(details?.location && !f.rplVehLocation?.trim() ? { rplVehLocation: details.location } : {}),
              // Assigned = decision resolved — matches the planner sync, which
              // clears replacement_decision once a vehicle covers the job.
              replacementDecision: '',
            }));
            setAssigningReplacement(false);
          }}
        />
      )}

      {/* Urgency picker — Recovery/Non-Recovery flow step 2. Urgent → nearest
          slot (server bumps to Wait List when full); Non-urgent → Wait List. */}
      {pickingUrgency && (
        <DispatchModal
          vehicleNumber={form.vehicleNumber || ''}
          flowLabel={initialJobType || 'Non-Recovery'}
          onClose={() => setPickingUrgency(false)}
          onSelect={handleUrgencyPick}
        />
      )}
    </div>
  );
}
