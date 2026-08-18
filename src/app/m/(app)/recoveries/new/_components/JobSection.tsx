'use client';

import { useId } from 'react';
import SectionHeader from '@/components/mobile/SectionHeader';
import Input from '@/components/ui/Input';
import type { JobTypeOption, SetField } from './types';

interface JobSectionProps {
  scope: string;
  jobPic: string;
  set: SetField;
  /** RECOVERY job types — suggestions only, the SRT may type a free scope. */
  jobTypes: JobTypeOption[];
}

/** JOB — what is being done and who is on it. The job type doubles as the job
 *  scope, so it stays a datalist-backed text input rather than a hard select. */
export default function JobSection({ scope, jobPic, set, jobTypes }: JobSectionProps) {
  const scopeListId = useId();

  return (
    <>
      <SectionHeader title="Job" />
      <div className="flex flex-col gap-4">
        <Input
          label="Job Type"
          inputSize="lg"
          value={scope}
          onChange={(e) => set('scope', e.target.value)}
          placeholder="e.g. Tow to workshop"
          list={scopeListId}
          autoComplete="off"
          required
        />
        <datalist id={scopeListId}>
          {jobTypes.map((t) => (
            <option key={t.id} value={t.label} />
          ))}
        </datalist>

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
