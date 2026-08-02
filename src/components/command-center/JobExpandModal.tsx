'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import AttachmentGrid from './AttachmentGrid';

export interface JobExpandData {
  id: string;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  company: string | null;
  jobScope: string | null;
  jobPic: string | null;
  status: string;
  taskStatus?: string | null;
  replacementVehicle: string | null;
  replacementVehicleModel?: string | null;
  rplVehLocation?: string | null;
  pickUpBy?: string | null;
  retBy?: string | null;
  remarks?: string | null;
  contactNumber?: string | null;
  username?: string | null;
  address?: string | null;
  sendToWorkshop?: string | null;
  jobTime?: string | null;
  timeSlotLabel?: string | null;
  photoUrls?: string[];
}

interface Props {
  job: JobExpandData;
  onClose: () => void;
  onEdit?: (jobId: string) => void;
}

/**
 * Full-screen expand modal in the spirit of the iOS home-screen folder:
 * backdrop blur + scale-in from ~90% to 100% with a brief fade. Shows the
 * job card blown up with read-only field grid. Click outside or Esc to close.
 */
export default function JobExpandModal({ job, onClose, onEdit }: Props) {
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!mounted) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing pattern; flagged after react-hooks plugin bump
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate; lazy init would mismatch hydration
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') startClose();
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
    // Mount-only by design: `startClose` is intentionally omitted — re-running
    // this effect would re-capture body overflow as 'hidden' and break the
    // restore-on-unmount, and the Esc listener must register exactly once.
    // react-doctor-disable-next-line react-doctor/exhaustive-deps -- mount-only by design: re-running would re-capture body overflow as 'hidden' and break restore-on-unmount; the Esc listener must register exactly once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startClose() {
    setClosing(true);
    setTimeout(onClose, 220);
  }

  if (!mounted) return null;

  const modal = (
    <div
      className={`fixed inset-0 z-[70] flex items-center justify-center p-4 transition-all duration-200 ${
        closing ? 'opacity-0' : 'opacity-100'
      }`}
      style={{ backdropFilter: 'blur(8px) saturate(140%)', WebkitBackdropFilter: 'blur(8px) saturate(140%)', background: 'rgba(10,10,10,0.45)' }}
      onClick={startClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') startClose();
      }}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- custom folder-zoom entry + closing-state timed exit animation (setTimeout 220ms) with backdrop blur on a z-[70] overlay; a top-layer native <dialog> can't host the delayed-close animation gate and would change stacking; matches the suppressed Dialog primitive's top-layer vs z-index layering rationale
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-expand-title"
    >
      <div
        className={`w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 transition-all duration-300 ease-out ${
          closing ? 'scale-90 opacity-0' : 'scale-100 opacity-100'
        }`}
        style={{
          animation: closing ? undefined : 'folder-zoom 260ms cubic-bezier(0.16, 1, 0.3, 1) both',
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        role="document"
      >
        {/* Header — dark with gold strip */}
        <div className="relative border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-6 py-5 text-[var(--color-band-fg)]">
          <button
            type="button"
            onClick={startClose}
            className="interactive absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-full bg-neutral-100 text-charcoal transition-colors hover:bg-neutral-200"
            aria-label="Close"
          >
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
          <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
            Detailing Job
            {job.timeSlotLabel ? ` · ${job.timeSlotLabel}` : ''}
          </p>
          <h2
            id="job-expand-title"
            className="font-display mt-1 text-3xl font-semibold tracking-tight"
          >
            {job.vehicleNumber || '—'}
          </h2>
          {job.vehicleModel && (
            <p className="mt-0.5 text-sm text-neutral-500">{job.vehicleModel}</p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-semibold">
              {job.status}
            </span>
            {job.taskStatus && (
              <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-600">
                Task · {job.taskStatus === 'DONE' ? 'Done' : 'To Do'}
              </span>
            )}
          </div>
        </div>

        {/* Body grid */}
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 px-6 py-5 sm:grid-cols-3">
          <Field label="Company" value={job.company} />
          <Field label="Job PIC" value={job.jobPic} />
          <Field label="Customer Contact" value={job.contactNumber} mono />
          <Field label="Customer Name" value={job.username} />
          <Field label="Pick-up by" value={job.pickUpBy} />
          <Field label="Return by" value={job.retBy} />
          <Field label="Replacement" value={job.replacementVehicle} />
          <Field label="Replacement model" value={job.replacementVehicleModel} />
          <Field label="Repl. location" value={job.rplVehLocation} />
          <Field label="Send to workshop" value={job.sendToWorkshop} />
          <Field label="Job time" value={job.jobTime} mono />
          <div className="col-span-2 sm:col-span-3">
            <Field label="Job scope" value={job.jobScope} multiline />
          </div>
          {job.address && (
            <div className="col-span-2 sm:col-span-3">
              <Field label="Address" value={job.address} multiline />
            </div>
          )}
          {job.remarks && (
            <div className="col-span-2 sm:col-span-3">
              <Field label="Remarks" value={job.remarks} multiline />
            </div>
          )}
          {(job.photoUrls ?? []).length > 0 && (
            <div className="col-span-2 sm:col-span-3">
              <p className="label-section text-[var(--color-gb-ink-soft)]">
                Attachment · {(job.photoUrls ?? []).length}
              </p>
              <div className="mt-1">
                <AttachmentGrid urls={job.photoUrls ?? []} />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-neutral-100 bg-[var(--color-surface)]/60 px-6 py-3">
          <button
            type="button"
            onClick={startClose}
            className="interactive rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50"
          >
            Close
          </button>
          {onEdit && (
            <button
              type="button"
              onClick={() => {
                onEdit(job.id);
                startClose();
              }}
              className="interactive inline-flex items-center gap-1.5 rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)]"
            >
              <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
              Edit in table
            </button>
          )}
        </div>
      </div>

      {/* react-doctor-disable-next-line react-doctor/no-unknown-property -- styled-jsx scoped/global style attributes */}
      <style jsx global>{`
        @keyframes folder-zoom {
          0% { opacity: 0; transform: scale(0.82); filter: blur(2px); }
          60% { opacity: 1; transform: scale(1.01); filter: blur(0); }
          100% { opacity: 1; transform: scale(1); }
        }
      `}</style>
    </div>
  );

  return createPortal(modal, document.body);
}

function Field({
  label,
  value,
  mono,
  multiline,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
  multiline?: boolean;
}) {
  const display = value && String(value).trim() ? value : null;
  return (
    <div>
      <p className="label-section text-[var(--color-gb-ink-soft)]">{label}</p>
      <p
        className={`mt-1 text-sm text-charcoal ${mono ? 'font-mono' : ''} ${
          multiline ? 'whitespace-pre-wrap' : 'truncate'
        }`}
      >
        {display || <span className="text-neutral-300">-</span>}
      </p>
    </div>
  );
}
