'use client';

import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import type { DetailingJob } from '../_lib/types';
import { s, JOB_TIME_OPTIONS } from '../_lib/constants';
import { ContractRecallRail, FleetSnapshotRail, type FleetInfo } from './FleetRecordRails';
import AddressFields from './AddressFields';
import ContactListInput from '@/components/ui/ContactListInput';
import VehicleNumberField from './VehicleNumberField';

interface EditJobModalProps {
  job: DetailingJob;
  onClose: () => void;
  onSaved: () => void;
}

/** Job fields editable from this modal — everything on the detail card EXCEPT
 *  Workshop & Job Scope (those stay in the inline paired editor). */
const FIELDS = [
  'vehicleNumber', 'vehicleModel', 'vehReplRemarks', 'replacementVehicleModel', 'backToBack', 'rplVehLocation',
  'company', 'username', 'contactNumber', 'address', 'userEmail',
  'jobTime', 'detailId',
  'retBy', 'remarks',
] as const;

type FieldKey = (typeof FIELDS)[number];

/**
 * Edit Job modal — mirrors the Add New Job layout (Vehicle / Customer /
 * Job Details sections) pre-filled from the job. Saves only changed fields
 * via PATCH /api/detailing. Workshop & Job Scope are deliberately absent.
 */
// react-doctor-disable-next-line react-doctor/no-giant-component -- cohesive job-edit modal; all fields share form/submit state, mirrors CreateJobModal
export default function EditJobModal({ job, onClose, onSaved }: EditJobModalProps) {
  useLockBodyScroll();
  const [initial] = useState<Record<FieldKey, string>>(
    () => Object.fromEntries(FIELDS.map((k) => [k, s(job[k as keyof DetailingJob] as string | null)])) as Record<FieldKey, string>,
  );
  const [form, setForm] = useState<Record<FieldKey, string>>({ ...initial });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const backdropRef = useRef<HTMLDivElement>(null);
  useFocusTrap(true, backdropRef, { onEscape: onClose });

  const set = (key: FieldKey, val: string) => setForm((f) => ({ ...f, [key]: val }));

  // Fleet-record rails (Contract & Recall / servicing snapshot) — same data
  // the Add New Job modal shows, keyed on the plate being edited.
  const plate = form.vehicleNumber.trim().toUpperCase();
  const { data: lookupData } = useQuery<{ success: boolean; data?: FleetInfo | null }>({
    queryKey: ['vehicle-lookup', plate],
    enabled: plate.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await fetch(`/api/detailing/vehicle-lookup?plate=${encodeURIComponent(plate)}`);
      if (!res.ok) throw new Error('Fleet lookup failed');
      return res.json();
    },
  });
  const fleetInfo = lookupData?.success ? lookupData.data ?? null : null;
  const inputCls = 'h-9 w-full rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal';
  const labelCls = 'label-th mb-1 block';
  const textareaCls = 'w-full rounded-lg border border-neutral-200 px-3 py-2 text-xs focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal resize-y';
  const cardCls = 'card p-5';

  const dirty = FIELDS.some((k) => form[k] !== initial[k]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const changed: Record<string, string> = {};
    for (const k of FIELDS) {
      if (form[k] !== initial[k]) changed[k] = form[k];
    }
    if (Object.keys(changed).length === 0) { onClose(); return; }
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/detailing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: job.id, ...changed }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error((errJson as { error?: string }).error || 'Failed to save');
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to save');
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4"
      onClick={(e) => { if (e.target === backdropRef.current) onClose(); }}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- mirrors CreateJobModal's custom overlay (mobile bottom-sheet + sticky header/footer)
      role="dialog"
      aria-modal="true"
      aria-label={`Edit job ${s(job.vehicleNumber)}`}
    >
      <div className={`w-full ${fleetInfo ? 'max-w-5xl' : 'max-w-2xl'} bg-white shadow-2xl animate-fade-in rounded-t-2xl sm:rounded-xl sm:mx-4 sm:mb-8 flex flex-col max-h-[90vh] overflow-hidden`}>
        <div className="sm:hidden flex justify-center pt-2 pb-1 shrink-0">
          <span className="block h-1 w-10 rounded-full bg-neutral-300" />
        </div>

        <div className="flex items-center justify-between border-b border-neutral-100 px-4 sm:px-6 py-3 sm:py-4 sticky top-0 bg-white z-10 shrink-0">
          <h2 className="text-base sm:text-lg font-semibold text-charcoal truncate pr-2">
            Edit Job: {s(job.vehicleNumber) || '—'}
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

        <form id="edit-job-form" onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="max-h-[80dvh] overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 sm:py-5 bg-[var(--color-muted-bg)]">
          <div className="flex items-start gap-4">

          {/* Contract & Recall — same left rail as Add New Job. */}
          {fleetInfo && <ContractRecallRail info={fleetInfo} />}

          <div className="min-w-0 flex-1 space-y-4">

            {/* ── Vehicle ── */}
            <section className={cardCls} aria-labelledby="ej-sec-vehicle">
              <p className="crm-caption">Section</p>
              <h3 id="ej-sec-vehicle" className="crm-heading mt-1">Vehicle</h3>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls} htmlFor="ej-vehicleNumber">Vehicle Number</label>
                  {/* Picking a suggestion updates the plate; the vehicle-lookup
                      useQuery above is keyed on it, so the rails refresh. */}
                  <VehicleNumberField
                    id="ej-vehicleNumber"
                    value={form.vehicleNumber}
                    onChange={(v) => set('vehicleNumber', v)}
                    inputCls={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="ej-vehicleModel">Vehicle Model</label>
                  <input id="ej-vehicleModel" value={form.vehicleModel} onChange={(e) => set('vehicleModel', e.target.value)} className={inputCls} />
                </div>
                {/* No Yes/No control in this modal (the decision lives on the
                    job row), so this sits in the same relative slot as it does
                    on the Add New Job form. */}
                <div className="sm:col-span-2">
                  <label className={labelCls} htmlFor="ej-vehReplRemarks">Veh Repl Remarks</label>
                  <textarea
                    id="ej-vehReplRemarks"
                    value={form.vehReplRemarks}
                    onChange={(e) => set('vehReplRemarks', e.target.value)}
                    rows={2}
                    maxLength={500}
                    placeholder="Notes about the replacement vehicle"
                    className={textareaCls}
                  />
                </div>
                <div>
                  <label className={labelCls} htmlFor="ej-replacementVehicleModel">Replacement Model</label>
                  <input id="ej-replacementVehicleModel" value={form.replacementVehicleModel} onChange={(e) => set('replacementVehicleModel', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="ej-backToBack">Back-To-Back</label>
                  <input id="ej-backToBack" value={form.backToBack} onChange={(e) => set('backToBack', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="ej-rplVehLocation">Rpl Veh Location</label>
                  <input id="ej-rplVehLocation" value={form.rplVehLocation} onChange={(e) => set('rplVehLocation', e.target.value)} className={inputCls} />
                </div>
              </div>
              <p className="mt-3 text-xs text-neutral-400">
                Replacement vehicle itself is managed with Assign / Remove on the job row. Workshop &amp; Job Scope are edited inline on the card.
              </p>
            </section>

            {/* ── Customer ── */}
            <section className={cardCls} aria-labelledby="ej-sec-customer">
              <p className="crm-caption">Section</p>
              <h3 id="ej-sec-customer" className="crm-heading mt-1">Customer</h3>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls} htmlFor="ej-company">Company</label>
                  <input id="ej-company" value={form.company} onChange={(e) => set('company', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="ej-username">Customer Name (Driver)</label>
                  <input id="ej-username" value={form.username} onChange={(e) => set('username', e.target.value)} className={inputCls} />
                </div>
                <ContactListInput
                  idPrefix="ej"
                  value={form.contactNumber}
                  onChange={(v) => set('contactNumber', v)}
                  inputClassName={inputCls}
                  labelClassName={labelCls}
                />
                <AddressFields
                  idPrefix="ej"
                  address={form.address}
                  onAddressChange={(v) => set('address', v)}
                  inputCls={inputCls}
                  labelCls={labelCls}
                />
                <div>
                  <label className={labelCls} htmlFor="ej-userEmail">User Email</label>
                  <input id="ej-userEmail" value={form.userEmail} onChange={(e) => set('userEmail', e.target.value)} type="email" className={inputCls} />
                </div>
              </div>
            </section>

            {/* ── Job Details ── */}
            <section className={cardCls} aria-labelledby="ej-sec-details">
              <p className="crm-caption">Section</p>
              <h3 id="ej-sec-details" className="crm-heading mt-1">Job Details</h3>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls} htmlFor="ej-jobTime">Job Time</label>
                  <select id="ej-jobTime" value={form.jobTime} onChange={(e) => set('jobTime', e.target.value)} className={inputCls}>
                    <option value="">—</option>
                    {/* Legacy free-text value stays selectable so an untouched
                        save doesn't silently clear it. */}
                    {form.jobTime && !JOB_TIME_OPTIONS.includes(form.jobTime) && (
                      <option value={form.jobTime}>{form.jobTime}</option>
                    )}
                    {JOB_TIME_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls} htmlFor="ej-detailId">Detail ID</label>
                  <input id="ej-detailId" value={form.detailId} onChange={(e) => set('detailId', e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="ej-retBy">Return By</label>
                  <input id="ej-retBy" value={form.retBy} onChange={(e) => set('retBy', e.target.value)} className={inputCls} />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className={labelCls} htmlFor="ej-remarks">Remarks</label>
                  <textarea id="ej-remarks" value={form.remarks} onChange={(e) => set('remarks', e.target.value)} rows={2} className={textareaCls} />
                </div>
              </div>
            </section>

            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}
          </div>

          {/* Servicing & compliance snapshot — same right rail as Add New Job. */}
          {fleetInfo && <FleetSnapshotRail info={fleetInfo} plate={plate} />}
          </div>
          </div>

          <div className="sticky bottom-0 border-t border-[var(--color-warm-border)] bg-white px-5 py-3 flex justify-end gap-2 z-10">
            <Button type="button" variant="command" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={submitting || !dirty} loading={submitting}>
              {submitting ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
