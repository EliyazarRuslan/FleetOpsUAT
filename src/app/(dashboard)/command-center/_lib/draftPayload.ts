import type { JobDraftRow } from '@/lib/aiJobs/draftRules';
import type { ScopePairDraft } from './createJobForm';
import { buildPayload } from './postJob';

/** A draft row as New Job form state (same keys the form edits) plus its one workshop/scope pair. */
export function draftFormValues(row: JobDraftRow): { form: Record<string, string>; pairs: ScopePairDraft[] } {
  return {
    form: {
      vehicleNumber: row.vehicleNumber,
      vehicleModel: row.vehicleModel,
      company: row.company,
      jobPic: row.jobPic,
      date: row.date,
      timeSlot: row.timeSlot,
      jobTime: row.jobTime,
      replacementDecision: row.replacementDecision,
      replacementVehicleModel: row.replacementVehicleModel,
      rplVehLocation: row.rplVehLocation,
      username: row.username,
      userEmail: row.userEmail,
      remarks: row.remarks,
      status: 'PENDING',
    },
    pairs: [{ workshop: row.workshop, scope: row.scope }],
  };
}

/** The POST /api/detailing body for a draft row — built by the form's own payload builder. */
export function draftPayload(row: JobDraftRow): Record<string, unknown> {
  const { form, pairs } = draftFormValues(row);
  // Job PIC goes in only through buildPayload's jobPic argument: a blank one
  // stays out, so the server records the creator, as the form's default does.
  const rest = Object.fromEntries(Object.entries(form).filter(([k]) => k !== 'jobPic'));
  return buildPayload(rest, pairs, row.jobPic, row.date);
}
