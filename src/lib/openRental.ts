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

/** True when a workshop visit (scope pair) is a combined Open-Close Rental leg:
 *  one trip where the CCR delivers the open-rental vehicle AND collects the
 *  close-rental one back. Planners write it several ways ("Open-Close Rental",
 *  "OPEN/CLOSE JOB", "Open Rental / Close Rental"), so every shape is matched.
 *
 *  Consumers MUST test this BEFORE isOpenRentalScopePair / isCloseRentalScopePair:
 *  the combined text also satisfies those single-leg checks ("open-close rental"
 *  contains "close rental"), so the narrower check would win the branch. */
export function isOpenCloseRentalScopePair(pair: {
  scope?: string | null;
  workshop?: string | null;
}): boolean {
  const text = `${pair.scope ?? ''} ${pair.workshop ?? ''}`.toLowerCase();
  return (
    text.includes('open-close') ||
    text.includes('open/close') ||
    text.includes('open close') ||
    (text.includes('open rental') && text.includes('close rental'))
  );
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
    // Open or Close Rental lane (a replacement moves Open → Close, and the
    // close-rental check-in must still find the job) or the pre-split RETURNS.
    // Safekeeping is never a rental handoff.
    (['OPEN_RENTAL', 'CLOSE_RENTAL', 'RETURNS'].includes(slot) && scope.includes('rental'))
  );
}
