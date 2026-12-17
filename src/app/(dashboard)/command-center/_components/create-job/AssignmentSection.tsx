'use client';

import { FieldShell } from '@/components/ui/form/LockedAdornment';
import Combobox from '@/components/ui/form/Combobox';
import FormField from '@/components/ui/form/FormField';
import { jobFieldVisible } from '../../_lib/jobFormFields';
import type { CcrRosterEntry } from '../../_lib/useCcrRoster';
import JobTextField from './JobTextField';
import { INPUT_CLS, type FormSectionProps } from './formStyles';
import { sectionStyles } from './sectionStyles';

interface AssignmentSectionProps extends FormSectionProps {
  /** Recovery/Breakdown flow: Job PIC becomes a CCR/SRT roster pick. */
  breakdownFlow?: boolean;
  ccrRoster?: CcrRosterEntry[];
  /** Resolved Job PIC for the read-only detailing input (Fleet CCE → login). */
  jobPic?: string;
}

/** Job PIC: CCR/SRT roster pick on the Recovery/Breakdown flow, else read-only (Fleet CCE → login). */
function JobPicField({ form, set, breakdownFlow, ccrRoster = [], jobPic, idPrefix }: AssignmentSectionProps & { idPrefix: string }) {
  if (breakdownFlow) {
    return (
      <Combobox
        id={`${idPrefix}-jobPic`}
        label="Job PIC"
        noun="CCR/SRT crew"
        placeholder="Search CCR/SRT"
        options={ccrRoster.map((r) => ({ value: r.name, label: r.name }))}
        value={form.jobPic || ''}
        onChange={(v) => set('jobPic', v)}
      />
    );
  }
  return (
    <FormField label="Job PIC" htmlFor={`${idPrefix}-jobPic`} hint="From the vehicle's fleet CCE, else you">
      <FieldShell locked>
        <input id={`${idPrefix}-jobPic`} value={jobPic ?? ''} readOnly className={`${INPUT_CLS} kit-text-field`} />
      </FieldShell>
    </FormField>
  );
}

/** Assignment card: Job PIC, pick-up/return by, send-to-workshop. Edit shows only what it saves (pick-up and return by). */
export default function AssignmentSection(props: AssignmentSectionProps) {
  const { form, set, mode = 'create', idPrefix = 'cj', layout } = props;
  const show = (k: string) => jobFieldVisible(mode, k);
  const cls = sectionStyles(layout);
  return (
    <section className={cls.section} aria-labelledby={`${idPrefix}-sec-assignment`}>
      <h3 id={`${idPrefix}-sec-assignment`} className={cls.title}>Assignment</h3>
      <div className={`${cls.gridTop} grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3`}>
        {show('jobPic') && <JobPicField {...props} idPrefix={idPrefix} />}
        {show('pickUpBy') && <JobTextField id={`${idPrefix}-pickUpBy`} label="Pick-up by" value={form.pickUpBy} onChange={(v) => set('pickUpBy', v)} />}
        <JobTextField id={`${idPrefix}-retBy`} label="Return by" value={form.retBy} onChange={(v) => set('retBy', v)} />
        {show('sendToWorkshop') && (
          <JobTextField
            id={`${idPrefix}-sendToWorkshop`}
            label="Send to workshop"
            hint="Leave blank to use the workshops above"
            value={form.sendToWorkshop}
            onChange={(v) => set('sendToWorkshop', v)}
            className="sm:col-span-2 lg:col-span-3"
          />
        )}
      </div>
    </section>
  );
}
