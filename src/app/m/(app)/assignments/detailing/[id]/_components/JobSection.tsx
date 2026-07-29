import Input from '@/components/ui/Input';
import CollapsibleSection from './CollapsibleSection';
import JobTypeRows from './JobTypeRows';
import WorkshopScopeRows from './WorkshopScopeRows';
import type { MobileWorkshopPair } from '@/lib/mobile/types';
import type { FormState, SetField, FieldErrors } from './types';
import type { SelectOption } from './constants';

interface JobSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
  fieldErrors: FieldErrors;
  // Attended banner
  attendedBy: string | null;
  locationActive: boolean;
  locationDenied: boolean;
  /** Start not pressed yet — show the "fields unlock after Start" hint. */
  notStarted: boolean;
  /** CCE hasn't decided Replacement Yes/No — Start stays locked. */
  replDecisionPending: boolean;
  /** Planner Workshop & Job Scope pairs — when present they replace the
   *  legacy job-type selector (read-only mirror of the web rows). */
  workshopPairs: MobileWorkshopPair[];
  // Job type rows (legacy jobs without workshop pairs)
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
  locked,
  fieldErrors,
  attendedBy,
  locationActive,
  locationDenied,
  notStarted,
  replDecisionPending,
  workshopPairs,
  onJobTypeChangeAt,
  onAddJobTypeRow,
  onRemoveJobTypeRow,
  jobTypeOptionsFor,
  canAddJobType,
  displayDetailNo,
}: JobSectionProps) {
  return (
    <>
      {notStarted && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
          <p className="text-sm font-medium text-amber-800">
            {replDecisionPending ? (
              <>
                Waiting for the CCE to decide{' '}
                <span className="font-semibold">Replacement Yes/No</span> — Start Job
                unlocks after the decision.
              </>
            ) : (
              <>
                Press <span className="font-semibold">Start Job</span> below to begin —
                fields unlock after start. Photos can be attached anytime.
              </>
            )}
          </p>
        </div>
      )}
      {attendedBy && (
        <div className="mb-4">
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
        </div>
      )}
      <CollapsibleSection title="Job">
      <div className="flex flex-col gap-4">
        <Input
          label="Detail No."
          inputSize="lg"
          value={displayDetailNo ?? form.detailNo}
          onChange={(e) => set('detailNo', e.target.value)}
          readOnly
          placeholder="CRSVC00019"
        />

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

        <div className="grid grid-cols-2 gap-3">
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

          <Input
            label="Reference"
            inputSize="lg"
            value={form.reference}
            onChange={(e) => set('reference', e.target.value)}
            readOnly={locked}
            placeholder="e.g. WO-12345"
          />
        </div>
      </div>
      </CollapsibleSection>
    </>
  );
}
