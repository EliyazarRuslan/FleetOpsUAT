'use client';

import type { CcrRosterEntry } from '../../_lib/useCcrRoster';
import { CARD_CLS, INPUT_CLS, LABEL_CLS, type FormSectionProps } from './formStyles';

interface AssignmentSectionProps extends FormSectionProps {
  /** Recovery/Breakdown flow: Job PIC becomes a CCR/SRT roster select. */
  breakdownFlow: boolean;
  ccrRoster: CcrRosterEntry[];
  /** Resolved Job PIC for the read-only detailing input (Fleet CCE → login). */
  jobPic: string;
}

/** Assignment card: Job PIC, pick-up/return by, send-to-workshop. */
export default function AssignmentSection({ form, set, breakdownFlow, ccrRoster, jobPic }: AssignmentSectionProps) {
  return (
    <section className={CARD_CLS} aria-labelledby="sec-assignment">
      <p className="crm-caption">Section</p>
      <h3 id="sec-assignment" className="crm-heading mt-1">Assignment</h3>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div>
          <label className={LABEL_CLS} htmlFor="cj-jobPic">Job PIC</label>
          {breakdownFlow ? (
            /* Recovery/Breakdown: PIC is picked from the CCR/SRT
               roster — whoever attends the breakdown owns the job. */
            <select
              id="cj-jobPic"
              value={form.jobPic || ''}
              onChange={(e) => set('jobPic', e.target.value)}
              className={INPUT_CLS}
            >
              <option value="">Select CCR/SRT…</option>
              {ccrRoster.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
            </select>
          ) : (
            <input
              id="cj-jobPic"
              value={jobPic}
              readOnly
              className={`${INPUT_CLS} bg-neutral-50 text-neutral-600`}
              placeholder="From Fleet CCE · falls back to your login"
            />
          )}
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="cj-pickUpBy">Pick Up By</label>
          <input id="cj-pickUpBy" value={form.pickUpBy || ''} onChange={(e) => set('pickUpBy', e.target.value)} className={INPUT_CLS} />
        </div>
        <div>
          <label className={LABEL_CLS} htmlFor="cj-retBy">Return By</label>
          <input id="cj-retBy" value={form.retBy || ''} onChange={(e) => set('retBy', e.target.value)} className={INPUT_CLS} />
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <label className={LABEL_CLS} htmlFor="cj-sendToWorkshop">Send to Workshop</label>
          <input id="cj-sendToWorkshop" value={form.sendToWorkshop || ''} onChange={(e) => set('sendToWorkshop', e.target.value)} className={INPUT_CLS} />
        </div>
      </div>
    </section>
  );
}
