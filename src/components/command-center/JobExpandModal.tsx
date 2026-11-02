'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import AttachmentGrid from './AttachmentGrid';
import { CspDiv } from '@/components/security/Csp';
import { cn as cspCn } from '@/lib/utils';
import RecordHeader, { type RecordHeaderStatus } from '@/components/ui/record/RecordHeader';
import { RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
import { FLEET_MISSING_TOKENS, isBlank, isMissing } from '@/lib/display';
import { jobStatusDisplay } from '@/app/(dashboard)/command-center/_lib/constants';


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
 * Stays a quick read-only view: editing hands off to the inline panel via
 * "Edit in table".
 */
export default function JobExpandModal({ job, onClose, onEdit }: Props) {
  useLockBodyScroll();
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- mounted IS read in render: `if (!mounted) return null` SSR-safe portal gate
  const [mounted, setMounted] = useState(false);
  const [closing, setClosing] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  // Trap activates on `mounted` — the portal renders null until then.
  useFocusTrap(mounted, overlayRef, { onEscape: () => startClose() });

  // react-doctor-disable-next-line react-doctor/rendering-hydration-no-flicker -- SSR portal gate: first client render must match the server's null before the portal mounts
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- pre-existing pattern; flagged after react-hooks plugin bump
    setMounted(true); // react-doctor-disable-line react-doctor/no-initialize-state -- SSR-safe portal gate; lazy init would mismatch hydration
  }, []);

  function startClose() {
    setClosing(true);
    setTimeout(onClose, 220);
  }

  if (!mounted) return null;

  const modal = (
    <div
      ref={overlayRef}
      className={cspCn(`fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 transition-all duration-200 ${
        closing ? 'opacity-0' : 'opacity-100'
      }`, 'csp-static-ebca80605d7f')}

      onClick={startClose}
      // react-doctor-disable-next-line react-doctor/prefer-html-dialog -- custom folder-zoom entry + closing-state timed exit animation (setTimeout 220ms) with backdrop blur; a top-layer native <dialog> can't host the delayed-close animation gate and would change stacking; matches the suppressed Dialog primitive's top-layer vs z-index layering rationale
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-expand-title"
    >
      <CspDiv
        className={`w-full max-w-2xl overflow-hidden rounded-2xl bg-surface-raised shadow-2xl ring-1 ring-black/5 transition-all duration-300 ease-out ${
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
            className="interactive absolute right-3 top-3 inline-flex size-8 items-center justify-center rounded-full bg-neutral-100 text-ink transition-colors hover:bg-neutral-200"
            aria-label="Close"
          >
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
          <JobExpandTitle job={job} />
        </div>

        {/* Body grid */}
        <JobExpandFields job={job} />

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-neutral-100 bg-[var(--color-surface)]/60 px-6 py-3">
          <button
            type="button"
            onClick={startClose}
            className="interactive rounded-md border border-neutral-200 bg-surface-raised px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50"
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
      </CspDiv>
    </div>
  );

  return createPortal(modal, document.body);
}

/** Eyebrow, plate, model, status and task inside the header band. */
function JobExpandTitle({ job }: { job: JobExpandData }) {
  const status = jobStatusDisplay(job.status);
  const statuses: RecordHeaderStatus[] = [{ label: status.label, tone: status.tone, title: 'Job status' }];
  if (job.taskStatus) {
    const done = job.taskStatus === 'DONE';
    statuses.push({ label: `Task · ${done ? 'Done' : 'To Do'}`, tone: done ? 'success' : 'neutral' });
  }
  return (
    <RecordHeader
      density="dialog"
      titleAs="h2"
      titleId="job-expand-title"
      eyebrow={`Detailing Job${job.timeSlotLabel ? ` · ${job.timeSlotLabel}` : ''}`}
      title={job.vehicleNumber || '—'}
      context={[isMissing(job.vehicleModel, FLEET_MISSING_TOKENS) ? null : job.vehicleModel]}
      statuses={statuses}
    />
  );
}

/** Read-only fields — the blown-up job card body. Values wrap; nothing is clipped. */
function JobExpandFields({ job }: { job: JobExpandData }) {
  const photoUrls = job.photoUrls ?? [];
  const field = (label: string, value: unknown, kind?: 'mono' | 'multiline', span?: 'full', tokens?: readonly string[]) => (
    <RecordField label={label} value={value} kind={kind} span={span} density="dialog" missingTokens={tokens} />
  );
  return (
    <div className="space-y-4 px-6 py-5">
      <RecordFieldGrid cols={3} className="gap-x-6 gap-y-4">
        {field('Company', job.company, undefined, undefined, FLEET_MISSING_TOKENS)}
        {field('Job PIC', job.jobPic)}
        {field('Customer Contact', job.contactNumber, 'mono')}
        {field('Customer Name', job.username)}
        {field('Pick-up by', job.pickUpBy)}
        {field('Return by', job.retBy)}
        {field('Replacement', job.replacementVehicle)}
        {field('Replacement model', job.replacementVehicleModel, undefined, undefined, FLEET_MISSING_TOKENS)}
        {field('Repl. location', job.rplVehLocation)}
        {field('Send to workshop', job.sendToWorkshop)}
        {field('Job time', job.jobTime, 'mono')}
        {field('Job scope', job.jobScope, 'multiline', 'full')}
        {!isBlank(job.address) && field('Address', job.address, 'multiline', 'full')}
        {!isBlank(job.remarks) && field('Remarks', job.remarks, 'multiline', 'full')}
      </RecordFieldGrid>
      {photoUrls.length > 0 && (
        <div>
          <p className="label-th">Attachment · {photoUrls.length}</p>
          <div className="mt-1">
            <AttachmentGrid urls={photoUrls} />
          </div>
        </div>
      )}
    </div>
  );
}
