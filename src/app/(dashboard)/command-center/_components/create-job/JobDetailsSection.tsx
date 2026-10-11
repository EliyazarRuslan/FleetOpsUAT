'use client';

import type { Dispatch, SetStateAction } from 'react';
import { JOB_TIME_OPTIONS } from '../../_lib/constants';
import type { ScopePairDraft } from '../../_lib/createJobForm';
import { CARD_CLS, INPUT_CLS, LABEL_CLS, REQ_MARK, TEXTAREA_CLS, type FormSectionProps } from './formStyles';

interface JobDetailsSectionProps extends FormSectionProps {
  /** Suggestion lists: workshops from Settings → Workshops, job scopes from Settings → Job Types. */
  workshops: string[];
  jobTypes: string[];
  scopePairs: ScopePairDraft[];
  setScopePairs: Dispatch<SetStateAction<ScopePairDraft[]>>;
}

/** Job Details card: job time, detail ID, Workshop & Job Scope rows, remarks. */
export default function JobDetailsSection({ form, set, workshops, jobTypes, scopePairs, setScopePairs }: JobDetailsSectionProps) {
  return (
    <section className={CARD_CLS} aria-labelledby="sec-job-details">
      <p className="crm-caption">Section</p>
      <h3 id="sec-job-details" className="crm-heading mt-1">Job Details</h3>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div>
          <label className={LABEL_CLS} htmlFor="cj-jobTime">Job Time</label>
          <select id="cj-jobTime" value={form.jobTime || ''} onChange={(e) => set('jobTime', e.target.value)} className={INPUT_CLS}>
            <option value="">—</option>
            {JOB_TIME_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="cj-detailId">Detail ID</label>
          <input id="cj-detailId" value={form.detailId || ''} onChange={(e) => set('detailId', e.target.value)} className={INPUT_CLS} />
        </div>
        {/* Status field removed — new jobs always start PENDING (form
            state default); Job Type select removed — job types now live
            in the Job Scope dropdown suggestions below. */}
        <div className="sm:col-span-2 lg:col-span-3">
          <span className={LABEL_CLS}>Workshop &amp; Job Scope {REQ_MARK}</span>
          {/* Shared suggestion lists: workshops from Settings → Workshops,
              job scopes from Settings → Job Types. */}
          <datalist id="cj-workshop-options">
            {workshops.map((w) => <option key={w} value={w} />)}
          </datalist>
          <datalist id="cj-scope-options">
            {jobTypes.map((t) => <option key={t} value={t} />)}
          </datalist>
          <div className="space-y-1.5">
            {scopePairs.map((r, i) => (
              <div key={i} className="flex items-start gap-1.5"> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- rows are positional drafts with no stable identity; submit reads live state, not keys */}
                <input
                  aria-label={`Workshop ${i + 1}`}
                  placeholder="Workshop"
                  list="cj-workshop-options"
                  value={r.workshop}
                  onChange={(e) => setScopePairs((prev) => prev.map((p, idx) => (idx === i ? { ...p, workshop: e.target.value } : p)))}
                  title={r.workshop || undefined}
                  className="h-9 min-w-36 flex-1 rounded-lg border border-neutral-200 bg-white px-3 text-xs focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
                />
                <input
                  aria-label={`Job scope ${i + 1}`}
                  placeholder="Job scope"
                  list="cj-scope-options"
                  value={r.scope}
                  onChange={(e) => setScopePairs((prev) => prev.map((p, idx) => (idx === i ? { ...p, scope: e.target.value } : p)))}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-neutral-200 bg-white px-3 text-xs focus:border-charcoal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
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
          <label className={LABEL_CLS} htmlFor="cj-remarks">Remarks</label>
          <textarea id="cj-remarks" value={form.remarks || ''} onChange={(e) => set('remarks', e.target.value)} rows={2} className={TEXTAREA_CLS} />
        </div>
      </div>
    </section>
  );
}
