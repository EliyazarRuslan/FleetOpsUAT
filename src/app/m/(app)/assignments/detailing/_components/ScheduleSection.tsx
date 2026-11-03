import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import DetailingFormSection from './DetailingFormSection';
import type { SectionView } from '../_lib/sectionStatus';
import { TIME_SLOT_OPTIONS } from './constants';
import type { FormState, SetField } from './types';

interface ScheduleSectionProps {
  form: FormState;
  set: SetField;
  /** Fields render read-only — job completed OR not started yet. */
  locked: boolean;
  /** Open state / status / summary from the page (absent = standalone, open). */
  view?: SectionView;
}

export default function ScheduleSection({ form, set, locked, view }: ScheduleSectionProps) {
  return (
    <>
      <DetailingFormSection id="schedule" view={view}>
      <div className="flex flex-col gap-4">
        {/* Detail Date + Start Time are the job clock — stamped by the Start
            button (server writes date_of_actual_detail + job_time), never
            hand-edited. */}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Detail Date"
            inputSize="lg"
            type="date"
            value={form.detailDate}
            readOnly
            disabled
          />

          <Input
            label="Start Time"
            inputSize="lg"
            type="time"
            value={form.startTime}
            readOnly
            disabled
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="timeSlot" className="label-th">Time Slot</label>
          <select
            id="timeSlot"
            value={form.timeSlot}
            onChange={(e) => set('timeSlot', e.target.value)}
            disabled={locked}
            className={cn(
              'h-11 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
              'appearance-none transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
              locked && 'bg-neutral-50 text-neutral-600',
            )}
          >
            <option value="">Select time slot…</option>
            {TIME_SLOT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        <Input
          label="Address of Detail"
          inputSize="lg"
          value={form.addressOfDetail}
          onChange={(e) => set('addressOfDetail', e.target.value)}
          readOnly={locked}
          placeholder="Detailing location"
        />
      </div>
    </DetailingFormSection>
    </>
  );
}
