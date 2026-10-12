'use client';

import Select from '@/components/ui/Select';
import { DateField } from '@/components/ui/form/DateField';
import { SLOT_META } from '../../_lib/constants';
import { CARD_CLS, type FormSectionProps } from './formStyles';

interface ScheduleSectionProps extends FormSectionProps {
  /** Recovery/Breakdown flow locks the Time Slot to the Breakdown lane. */
  breakdownFlow: boolean;
}

/** Schedule card — above Job Details: date + time slot (Add job only; rescheduling lives on the job). */
export default function ScheduleSection({ form, set, breakdownFlow, idPrefix = 'cj' }: ScheduleSectionProps) {
  const slots = breakdownFlow ? SLOT_META.filter((s) => s.key === 'BREAKDOWN') : SLOT_META;
  return (
    <section className={CARD_CLS} aria-labelledby={`${idPrefix}-sec-schedule`}>
      <h3 id={`${idPrefix}-sec-schedule`} className="crm-heading">Schedule</h3>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <DateField id={`${idPrefix}-date`} label="Date" required value={form.date || ''} onChange={(v) => set('date', v)} />
        <Select
          id={`${idPrefix}-timeSlot`}
          label="Time slot"
          required
          value={form.timeSlot}
          onChange={(e) => set('timeSlot', e.target.value)}
          options={slots.map((s) => ({ value: s.key, label: s.label }))}
          disabled={slots.length < 2}
          placeholder="Select time slot"
        />
      </div>
    </section>
  );
}
