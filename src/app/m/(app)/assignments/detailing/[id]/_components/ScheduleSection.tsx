import Input from '@/components/ui/Input';
import { cn } from '@/lib/utils';
import SectionHeader from './SectionHeader';
import { TIME_SLOT_OPTIONS } from './constants';
import type { FormState, SetField } from './types';

interface ScheduleSectionProps {
  form: FormState;
  set: SetField;
  isCompleted: boolean;
}

export default function ScheduleSection({ form, set, isCompleted }: ScheduleSectionProps) {
  return (
    <>
      <SectionHeader title="Schedule" />
      <div className="flex flex-col gap-4">
        {/* Detail Date + Start Time are the job clock — stamped by the Start
            button (server writes date_of_actual_detail + job_time), never
            hand-edited. */}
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

        <div className="flex flex-col gap-1.5">
          <label htmlFor="timeSlot" className="label-th">Time Slot</label>
          <select
            id="timeSlot"
            value={form.timeSlot}
            onChange={(e) => set('timeSlot', e.target.value)}
            disabled={isCompleted}
            className={cn(
              'h-10 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900',
              'appearance-none transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
              isCompleted && 'bg-neutral-50 text-neutral-600',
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
          readOnly={isCompleted}
          placeholder="Detailing location"
        />
      </div>
    </>
  );
}
