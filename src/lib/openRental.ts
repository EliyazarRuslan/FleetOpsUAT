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
