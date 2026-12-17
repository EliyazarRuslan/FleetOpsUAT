'use client';

import { useState } from 'react';
import CaseSection from '@/components/ui/case/CaseSection';
import type { CaseField } from '@/components/ui/case/caseFields';
import type { CaseEditApi } from '@/components/ui/case/useCaseEdit';
import { useEditableFields } from '@/hooks/useEditableFields';
import JobDetailPanel from '@/app/(dashboard)/command-center/_components/JobDetailPanel';
import type { SendTarget } from '@/app/(dashboard)/command-center/_lib/types';
import type { SourceJob } from '../_lib/types';

const or = (v: string | null | undefined) => v ?? '';

/** Read view of the source job; the fields the role may edit carry `edit`. */
function jobFields(j: SourceJob, canEdit: (key: string) => boolean): CaseField[] {
  const editable = (key: string, kind?: 'textarea' | 'tel') => (canEdit(key) ? { edit: { kind } } : {});
  return [
    { key: 'detailId', label: 'Detail no.', value: or(j.detailId) },
    { key: 'jobType', value: or(j.jobType) },
    { key: 'jobPic', label: 'Job PIC (SRT)', value: or(j.jobPic), ...editable('jobPic') },
    { key: 'username', label: 'Customer name', value: or(j.customerName), ...editable('username') },
    { key: 'contactNumber', label: 'Customer contact', value: or(j.contactNumber), ...editable('contactNumber', 'tel') },
    { key: 'company', value: or(j.company), ...editable('company') },
    { key: 'replacementVehicle', label: 'Replacement', value: [j.replacementVehicle, j.replacementVehicleModel].filter(Boolean).join(' · ') },
    { key: 'address', value: or(j.address), wide: true, ...editable('address', 'textarea') },
    { key: 'remarks', value: or(j.remarks), wide: true, ...editable('remarks', 'textarea') },
  ];
}

/**
 * The planner job a case was replicated from: read-only by default, Edit for
 * the fields the board's job panel already lets this role edit (saved through
 * the same staged detailing PATCH).
 */
export function SourceJobSection({ job, edit }: { job: SourceJob; edit: CaseEditApi }) {
  // null = permissions still loading: allow, the server enforces regardless.
  const editable = useEditableFields('detailing');
  const canEdit = (key: string) => editable === null || editable.has(key);
  return <CaseSection title="Job" fields={jobFields(job, canEdit)} edit={edit} />;
}

/** The board's full job panel (scope editor, runner progress, claim), collapsed by default. */
export function PlannerJobPanel({ jobId, handleSave, setSendTarget }: { jobId: string; handleSave: (id: string, key: string, value: string) => void; setSendTarget: (t: SendTarget | null) => void }) {
  const [open, setOpen] = useState(false);
  const bodyId = `planner-job-${jobId}`;
  return (
    <section className="overflow-hidden rounded-lg border border-neutral-200">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={bodyId}
        className="interactive dashboard-touch flex w-full items-center gap-2 bg-neutral-50 px-4 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <svg className={`size-3 shrink-0 text-neutral-500 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
        <span className="text-xs font-semibold text-ink">Planner job detail</span>
        <span className="text-xs text-neutral-500">Workshop scopes, SRT progress, claim</span>
      </button>
      {open && (
        <div id={bodyId} className="bg-surface-raised">
          <JobDetailPanel jobId={jobId} handleSave={handleSave} setSendTarget={setSendTarget} />
        </div>
      )}
    </section>
  );
}
