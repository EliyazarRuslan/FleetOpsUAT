/** True when a workshop visit (scope pair) is an Open Rental delivery leg —
 *  scopes are hand-typed, and some legacy rows carry the text in the workshop
 *  field, so both are matched trimmed and case-insensitively. */
export function isOpenRentalScopePair(pair: {
  scope?: string | null;
  workshop?: string | null;
}): boolean {
  return `${pair.scope ?? ''} ${pair.workshop ?? ''}`.toLowerCase().includes('open rental');
}

/** True when a workshop visit (scope pair) is a Close Rental collection leg —
 *  the CCR receives the vehicle back from the customer. Same tolerant
 *  matching as the open-rental check. */
export function isCloseRentalScopePair(pair: {
  scope?: string | null;
  workshop?: string | null;
}): boolean {
  return `${pair.scope ?? ''} ${pair.workshop ?? ''}`.toLowerCase().includes('close rental');
}

/** True when a planner / detailing row represents an Open Rental handoff. */
export function isOpenRentalDetailingJob(job: {
  purposeOfDetail?: string | null;
  jobScope?: string | null;
  timeSlot?: string | null;
  jobType?: string | null;
}): boolean {
  const purpose = (job.purposeOfDetail ?? job.jobType ?? '').trim().toLowerCase();
  const scope = (job.jobScope ?? '').trim().toLowerCase();
  const slot = (job.timeSlot ?? '').trim().toUpperCase();
  return (
    purpose === 'open rental' ||
    (slot === 'RETURNS' && scope.includes('rental'))
  );
}
