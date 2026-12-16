'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import type { Dispatch, SetStateAction } from 'react';
import Select from '@/components/ui/Select';
import Combobox from '@/components/ui/form/Combobox';
import FieldLabel from '@/components/ui/form/FieldLabel';
import { namesToOptions } from '@/components/ui/form/lookups';
import { JOB_TIME_OPTIONS } from '../../_lib/constants';
import type { ScopePairDraft } from '../../_lib/createJobForm';
import JobTextField from './JobTextField';
import type { FormSectionProps } from './formStyles';
import { sectionStyles } from './sectionStyles';

interface JobDetailsSectionProps extends FormSectionProps {
  /** Master lists: workshops from Settings → Workshops, job scopes from Settings → Job Types. Add job only. */
  workshops?: string[];
  jobTypes?: string[];
  scopePairs?: ScopePairDraft[];
  setScopePairs?: Dispatch<SetStateAction<ScopePairDraft[]>>;
}

/** Job time options; a legacy free-text value stays listed so an untouched save keeps it. */
function jobTimeOptions(current: string | undefined) {
  const legacy = current && !JOB_TIME_OPTIONS.includes(current) ? [current] : [];
  return [{ value: '', label: 'No job time' }, ...[...legacy, ...JOB_TIME_OPTIONS].map((t) => ({ value: t, label: t }))];
}

/** Job details card: job time, detail ID, workshop and job scope rows (Add job), remarks. */
export default function JobDetailsSection({ form, set, workshops = [], jobTypes = [], scopePairs, setScopePairs, mode = 'create', idPrefix = 'cj', layout }: JobDetailsSectionProps) {
  const id = (k: string) => `${idPrefix}-${k}`;
  const cls = sectionStyles(layout);
  return (
    <section className={cls.section} aria-labelledby={id('sec-job-details')}>
      <h3 id={id('sec-job-details')} className={cls.title}>Job details</h3>
      <div className={`${cls.gridTop} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3`}>
        <Select id={id('jobTime')} label="Job time" value={form.jobTime || ''} onChange={(e) => set('jobTime', e.target.value)} options={jobTimeOptions(form.jobTime)} />
        <JobTextField id={id('detailId')} label="Detail ID" value={form.detailId} onChange={(v) => set('detailId', v)} />
        {mode === 'create' && scopePairs && setScopePairs ? (
          <ScopePairRows idPrefix={idPrefix} workshops={workshops} jobTypes={jobTypes} scopePairs={scopePairs} setScopePairs={setScopePairs} />
        ) : (
          <p className="self-end text-xs text-neutral-500 sm:col-span-2 lg:col-span-1">Workshop and job scope are edited inline on the job card.</p>
        )}
        <JobTextField id={id('remarks')} label="Remarks" multiline value={form.remarks} onChange={(v) => set('remarks', v)} className="sm:col-span-2 lg:col-span-3" />
      </div>
    </section>
  );
}

interface ScopePairRowsProps {
  idPrefix: string;
  workshops: string[];
  jobTypes: string[];
  scopePairs: ScopePairDraft[];
  setScopePairs: Dispatch<SetStateAction<ScopePairDraft[]>>;
}

/** Workshop + job scope rows: pick from the master lists or type a new value (same as the job card editor). */
function ScopePairRows({ idPrefix, workshops, jobTypes, scopePairs, setScopePairs }: ScopePairRowsProps) {
  const workshopOptions = namesToOptions(workshops);
  const scopeOptions = namesToOptions(jobTypes);
  const patch = (i: number, next: Partial<ScopePairDraft>) =>
    setScopePairs((prev) => prev.map((p, idx) => (idx === i ? { ...p, ...next } : p)));
  return (
        <div className="sm:col-span-2 lg:col-span-3">
          <FieldLabel label="Workshop and job scope" required className="mb-1" />
          <div className="space-y-1.5">
            {scopePairs.map((r, i) => (
              <div key={i} className="flex items-start gap-1.5"> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- rows are positional drafts with no stable identity; submit reads live state, not keys */}
                <Combobox
                  id={`${idPrefix}-workshop-${i}`}
                  aria-label={`Workshop ${i + 1}`}
                  noun="workshops"
                  placeholder="Workshop"
                  options={workshopOptions}
                  allowFreeText
                  value={r.workshop}
                  onChange={(v) => patch(i, { workshop: v })}
                  className="min-w-36 flex-1"
                />
                <Combobox
                  id={`${idPrefix}-scope-${i}`}
                  aria-label={`Job scope ${i + 1}`}
                  noun="job scopes"
                  placeholder="Job scope"
                  options={scopeOptions}
                  allowFreeText
                  value={r.scope}
                  onChange={(v) => patch(i, { scope: v })}
                  className="min-w-0 flex-1"
                />
                {scopePairs.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setScopePairs((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev))}
                    title="Remove this workshop entry"
                    aria-label={`Remove workshop entry ${i + 1}`}
                    className="interactive touch-hit mt-1.5 shrink-0 rounded p-1 text-neutral-500 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-fg)]"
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
              // flat-allow: dashed add-row button
              className={`interactive touch-hit inline-flex items-center gap-1 rounded-md border border-dashed border-neutral-300 px-2 py-1 text-xs font-semibold text-neutral-500 hover:border-ink hover:text-ink ${DISABLED_CONTROL}`}
            >
              <svg className="size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              Add workshop
            </button>
          </div>
        </div>
  );
}
