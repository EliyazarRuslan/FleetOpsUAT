'use client';

import { useId } from 'react';
import SectionHeader from '@/components/mobile/SectionHeader';
import Input from '@/components/ui/Input';
import type { JobTypeOption, ScopePair, SetField } from './types';

interface JobSectionProps {
  pairs: ScopePair[];
  setPairs: (updater: (prev: ScopePair[]) => ScopePair[]) => void;
  jobPic: string;
  set: SetField;
  /** RECOVERY job types — scope suggestions; the SRT may type a free scope. */
  jobTypes: JobTypeOption[];
  /** GBCR workshop partners — workshop suggestions. */
  workshops: string[];
}

/**
 * JOB — Workshop & Job Scope visit pairs, mirroring the Recovery Form's Job
 * section: each row is one workshop visit with its scope; + adds another,
 * ✕ removes one. Job PIC follows.
 */
export default function JobSection({ pairs, setPairs, jobPic, set, jobTypes, workshops }: JobSectionProps) {
  const scopeListId = useId();
  const workshopListId = useId();

  const pill =
    'h-12 rounded-full border border-[var(--color-warm-border)] bg-white px-4 text-sm focus:border-charcoal focus:outline-none';

  return (
    <>
      <SectionHeader title="Job" />
      <div className="flex flex-col gap-4">
        <div>
          <span className="mb-1.5 block text-xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">
            Workshop &amp; Job Scope <span className="text-red-500">*</span>
          </span>
          <datalist id={workshopListId}>
            {workshops.map((w) => <option key={w} value={w} />)}
          </datalist>
          <datalist id={scopeListId}>
            {jobTypes.map((t) => <option key={t.id} value={t.label} />)}
          </datalist>
          <div className="space-y-2">
            {pairs.map((p, i) => (
              <div key={i} className="flex items-center gap-2"> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- rows are positional drafts with no stable identity */}
                <input
                  aria-label={`Workshop ${i + 1}`}
                  placeholder="Workshop"
                  list={workshopListId}
                  value={p.workshop}
                  onChange={(e) =>
                    setPairs((prev) => prev.map((r, idx) => (idx === i ? { ...r, workshop: e.target.value } : r)))
                  }
                  className={`${pill} min-w-0 flex-1`}
                  title={p.workshop || undefined}
                  autoComplete="off"
                />
                <input
                  aria-label={`Job scope ${i + 1}`}
                  placeholder="Job scope"
                  list={scopeListId}
                  value={p.scope}
                  onChange={(e) =>
                    setPairs((prev) => prev.map((r, idx) => (idx === i ? { ...r, scope: e.target.value } : r)))
                  }
                  className={`${pill} min-w-0 flex-1`}
                  autoComplete="off"
                />
                {pairs.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setPairs((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev))}
                    aria-label={`Remove visit ${i + 1}`}
                    className="interactive shrink-0 rounded p-1.5 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                )}
              </div>
            ))}
            {pairs.length < 10 && (
              <button
                type="button"
                onClick={() => setPairs((prev) => [...prev, { workshop: '', scope: '' }])}
                className="interactive rounded-full border border-dashed border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-500 hover:border-charcoal hover:text-charcoal"
              >
                + Add workshop
              </button>
            )}
          </div>
        </div>

        <Input
          label="Job PIC"
          inputSize="lg"
          value={jobPic}
          onChange={(e) => set('jobPic', e.target.value)}
          placeholder="Person in charge"
        />
      </div>
    </>
  );
}
