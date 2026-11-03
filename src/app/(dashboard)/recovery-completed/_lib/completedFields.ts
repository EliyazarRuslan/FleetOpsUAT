import type { CaseField } from '@/components/ui/case/caseFields';
import { fmtDate } from '@/lib/format/date';
import { statusLabel } from '@/lib/status/statusTone';
import { replacementLabel } from './format';
import type { CompletedRecovery } from './types';

const text = (v: string | null | undefined) => v ?? '';

/** Read-only fields of a completed recovery job, in the order the drawer shows them. */
export function completedJobFields(r: CompletedRecovery): CaseField[] {
  return [
    { key: 'detailId', label: 'Job ref', value: text(r.detail_id) },
    { key: 'jobDate', label: 'Job date', value: r.job_date ? fmtDate(r.job_date) : '' },
    { key: 'jobTime', label: 'Job time', value: text(r.job_time) },
    { key: 'jobPic', label: 'Job PIC (SRT)', value: text(r.job_pic) },
    { key: 'attendedBy', label: 'Attended by (SRT)', value: text(r.attended_by) },
    { key: 'completedBy', label: 'Completed by', value: text(r.completed_by) },
    { key: 'company', label: 'Company', value: text(r.company) },
    { key: 'customer', label: 'Customer name (driver)', value: text(r.username) },
    { key: 'contactNumber', label: 'Contact number', value: text(r.contact_number) },
    { key: 'userEmail', label: 'Customer email', value: text(r.user_email) },
    { key: 'jobScope', label: 'Job scope', value: text(r.job_scope) },
    { key: 'workshop', label: 'Workshop', value: text(r.send_to_workshop) },
    { key: 'recoveryStatus', label: 'Field recovery', value: r.recovery_status ? statusLabel(r.recovery_status) : '' },
    { key: 'returnBy', label: 'Return by', value: text(r.ret_by) },
    { key: 'replacement', label: 'Replacement vehicle', value: text(replacementLabel(r)) },
    { key: 'replacementLocation', label: 'Replacement vehicle location', value: text(r.rpl_veh_location) },
    { key: 'backToBack', label: 'Back-to-back', value: text(r.back_to_back) },
    { key: 'address', label: 'Address', value: text(r.address ?? r.case_location), wide: true },
    { key: 'incident', label: 'Incident', value: text(r.case_summary), wide: true },
    { key: 'actionTaken', label: 'Action taken', value: text(r.action_taken), wide: true },
    { key: 'remarks', label: 'Remarks', value: text(r.remarks), wide: true },
    { key: 'replacementRemarks', label: 'Replacement remarks', value: text(r.veh_repl_remarks), wide: true },
  ];
}
