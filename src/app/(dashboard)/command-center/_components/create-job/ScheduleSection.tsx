'use client';

import Select from '@/components/ui/Select';
import { DateField } from '@/components/ui/form/DateField';
import { scheduleSlotOptions } from '../../_lib/createJobForm';
import { CARD_CLS, type FormSectionProps } from './formStyles';

interface ScheduleSectionProps extends FormSectionProps {
  /** Recovery/Breakdown flow locks the Time Slot to the Breakdown lane. */
  breakdownFlow?: boolean;
}

/** Schedule card — second on Add and Edit job: date + time slot. */
export default function ScheduleSection({ form, set, breakdownFlow = false, mode = 'create', idPrefix = 'cj' }: ScheduleSectionProps) {
  // Edit keeps the job's current lane listed, even a legacy one.
  const slots = scheduleSlotOptions({ breakdownFlow, current: mode === 'edit' ? form.timeSlot : undefined });
  return (
    <section className={CARD_CLS} aria-labelledby={`${idPrefix}-sec-schedule`}>
      <h3 id={`${idPrefix}-sec-schedule`} className="crm-heading">Schedule</h3>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <DateField id={`${idPrefix}-date`} label="Date" required value={form.date || ''} onChange={(v) => set('date', v)} />
        {/* Breakdown flow: one lane only, so no picker — the form keeps timeSlot = BREAKDOWN. */}
        {!breakdownFlow && (
          <Select
            id={`${idPrefix}-timeSlot`}
            label="Time slot"
            required
            value={form.timeSlot}
            onChange={(e) => set('timeSlot', e.target.value)}
            options={slots}
            placeholder="Select time slot"
          />
        )}
      </div>
    </section>
  );
}
