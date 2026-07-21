import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import SectionHeader from './SectionHeader';
import JobTypeRows from './JobTypeRows';
import type { FormState, SetField, FieldErrors } from './types';
import type { SelectOption } from './constants';

interface JobSectionProps {
  form: FormState;
  set: SetField;
  isCompleted: boolean;
  fieldErrors: FieldErrors;
  // Attended banner / Start
  attendedBy: string | null;
  locationActive: boolean;
  locationDenied: boolean;
  starting: boolean;
  submitting: boolean;
  saving: boolean;
  onStart: () => void;
  // Job type rows
  onJobTypeChangeAt: (index: number, value: string) => void;
  onAddJobTypeRow: () => void;
  onRemoveJobTypeRow: (index: number) => void;
  jobTypeOptionsFor: (index: number) => SelectOption[];
  canAddJobType: boolean;
  /** Per-CCR job number (e.g. CRSVC00037-01) — shown instead of the shared
   *  detail number; display only, form state keeps the shared value. */
  displayDetailNo?: string | null;
}

export default function JobSection({
  form,
  set,
  isCompleted,
  fieldErrors,
  attendedBy,
  locationActive,
  locationDenied,
  starting,
  submitting,
  saving,
  onStart,
  onJobTypeChangeAt,
  onAddJobTypeRow,
  onRemoveJobTypeRow,
  jobTypeOptionsFor,
  canAddJobType,
  displayDetailNo,
}: JobSectionProps) {
  return (
    <>
      <SectionHeader title="Job" />
      {(attendedBy || !isCompleted) && (
        <div className="mb-4">
          {attendedBy ? (
            <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2.5">
              <span className="size-2 rounded-full bg-emerald-500" aria-hidden />
              <p className="text-sm font-medium text-emerald-800">
                Attended by {attendedBy}
              </p>
              {locationActive ? (
                <span className="ml-auto flex items-center gap-1.5 text-xs text-emerald-700">
                  <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden />
                  Location sharing
                </span>
              ) : locationDenied ? (
                <span className="ml-auto text-xs text-amber-700">Location blocked — allow in browser</span>
              ) : (
                <span className="ml-auto text-xs text-neutral-400">Locating…</span>
              )}
            </div>
          ) : (
            <Button
              type="button"
              size="lg"
              loading={starting}
              disabled={starting || submitting || saving}
              className="w-full"
              onClick={onStart}
            >
              {starting ? 'Starting…' : 'Start'}
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-col gap-4">
        <Input
          label="Detail No."
          inputSize="lg"
          value={displayDetailNo ?? form.detailNo}
          onChange={(e) => set('detailNo', e.target.value)}
          readOnly
          placeholder="CRSVC00019"
        />

        <JobTypeRows
          purposeOfDetail={form.purposeOfDetail}
          isCompleted={isCompleted}
          canAdd={canAddJobType}
          optionsFor={jobTypeOptionsFor}
          onChangeAt={onJobTypeChangeAt}
          onAddRow={onAddJobTypeRow}
          onRemoveRow={onRemoveJobTypeRow}
        />

        <Input
          label="Job PIC"
          inputSize="lg"
          value={form.jobPic}
          onChange={(e) => set('jobPic', e.target.value)}
          readOnly={isCompleted}
          placeholder="Person in charge"
          error={fieldErrors.jobPic}
          required
        />

        <Input
          label="Reference"
          inputSize="lg"
          value={form.reference}
          onChange={(e) => set('reference', e.target.value)}
          readOnly={isCompleted}
          placeholder="e.g. WO-12345"
        />
      </div>
    </>
  );
}
