/** Inline error for the job-date range, or null when it can be applied. Values are 'yyyy-MM-dd'. */
export function dateRangeError(from: string, to: string): string | null {
  if (from && to && from > to) return '“Job date to” must be on or after “Job date from”.';
  return null;
}
