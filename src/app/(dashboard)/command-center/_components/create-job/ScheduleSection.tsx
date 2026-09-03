'use client';

import { SLOT_META } from '../../_lib/constants';
import { CARD_CLS, INPUT_CLS, LABEL_CLS, REQ_MARK, type FormSectionProps } from './formStyles';

interface ScheduleSectionProps extends FormSectionProps {
  /** Recovery/Breakdown flow locks the Time Slot to the Breakdown lane. */
  breakdownFlow: boolean;
}

/** Schedule card — above Job Details: date + time slot. */
export default function ScheduleSection({ form, set, breakdownFlow }: ScheduleSectionProps) {
  return (
    <section className={CARD_CLS} aria-labelledby="sec-schedule">
      <p className="crm-caption">Section</p>
      <h3 id="sec-schedule" className="crm-heading mt-1">Schedule</h3>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={LABEL_CLS} htmlFor="cj-date">Date {REQ_MARK}</label>
          <input
            id="cj-date"
            type="date"
            value={form.date || ''}
            onChange={(e) => set('date', e.target.value)}
            className={INPUT_CLS}
            required
            aria-required="true"
          />
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="cj-timeSlot">Time Slot {REQ_MARK}</label>
          <select
            id="cj-timeSlot"
            value={form.timeSlot}
            onChange={(e) => set('timeSlot', e.target.value)}
            className={INPUT_CLS}
            required
            aria-required="true"
          >
            {(breakdownFlow ? SLOT_META.filter((s) => s.key === 'BREAKDOWN') : SLOT_META)
              .map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </div>
      </div>
    </section>
  );
}
