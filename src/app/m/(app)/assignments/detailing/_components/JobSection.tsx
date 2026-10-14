import Input from '@/components/ui/Input';
import DetailingFormSection from './DetailingFormSection';
import JobTypeRows from './JobTypeRows';
import WorkshopScopeRows from './WorkshopScopeRows';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import type { SectionView } from '../_lib/sectionStatus';
import type { FormState, SetField, FieldErrors } from './types';
import type { SelectOption } from './constants';

interface JobSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
  fieldErrors: FieldErrors;
  /** Planner Workshop & Job Scope pairs — when present they replace the
   *  legacy job-type selector (read-only mirror of the web rows). */
  workshopPairs: MobileWorkshopPair[];
  // Job type rows (legacy jobs without workshop pairs)
  onJobTypeChangeAt: (index: number, value: string) => void;
  onAddJobTypeRow: () => void;
  onRemoveJobTypeRow: (index: number) => void;
  jobTypeOptionsFor: (index: number) => SelectOption[];
  canAddJobType: boolean;
  /** Open state / status / summary from the page (absent = standalone, open). */
  view?: SectionView;
}

/** Workshop & job scope (or legacy job types) and the Job PIC. The Start /
 *  attended state lives in the visit header and the action bar. */
export default function JobSection({
  form,
  set,
  locked,
  fieldErrors,
  workshopPairs,
  onJobTypeChangeAt,
  onAddJobTypeRow,
  onRemoveJobTypeRow,
  jobTypeOptionsFor,
  canAddJobType,
  view,
}: JobSectionProps) {
  return (
    <DetailingFormSection id="job" view={view}>
      <div className="flex flex-col gap-4">
        {workshopPairs.length > 0 ? (
          <WorkshopScopeRows pairs={workshopPairs} />
        ) : (
          <JobTypeRows
            purposeOfDetail={form.purposeOfDetail}
            locked={locked}
            canAdd={canAddJobType}
            optionsFor={jobTypeOptionsFor}
            onChangeAt={onJobTypeChangeAt}
            onAddRow={onAddJobTypeRow}
            onRemoveRow={onRemoveJobTypeRow}
          />
        )}

        <Input
          label="Job PIC"
          inputSize="lg"
          value={form.jobPic}
          onChange={(e) => set('jobPic', e.target.value)}
          readOnly={locked}
          placeholder="Person in charge"
          error={fieldErrors.jobPic}
          required
        />
      </div>
    </DetailingFormSection>
  );
}
