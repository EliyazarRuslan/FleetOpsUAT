/**
 * Mobile (/m) detail-screen routes.
 *
 * Every detail screen takes its record id from the query string
 * (`?id=…`) rather than a dynamic `[id]` segment. That keeps each route a
 * single static page the service worker can precache, so a driver can open
 * any job offline even if that exact job was never opened online — see
 * `public/sw.js` PRECACHE_ROUTES, which must list every pathname below.
 */

export const BREAKDOWN_FORM_PATH = '/m/assignments/breakdown';
export const DETAILING_FORM_PATH = '/m/assignments/detailing';
export const RECOVERY_DETAIL_PATH = '/m/recoveries/detail';
export const RECOVERY_JOB_FORM_PATH = '/m/recoveries/job';
export const VOUCHER_FORM_PATH = '/m/voucher-forms/detail';
export const ACCIDENT_REPORT_PATH = '/m/accidents/report';
export const AGREEMENT_SIGN_PATH = '/m/assignments/detailing/agreement';

/** Bare pathnames of every detail screen — mirrored in the SW precache list. */
export const MOBILE_DETAIL_ROUTES: readonly string[] = [
  BREAKDOWN_FORM_PATH,
  DETAILING_FORM_PATH,
  RECOVERY_DETAIL_PATH,
  RECOVERY_JOB_FORM_PATH,
  VOUCHER_FORM_PATH,
  ACCIDENT_REPORT_PATH,
  AGREEMENT_SIGN_PATH,
];

function withId(path: string, id: string | number, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams({ id: String(id), ...extra });
  return `${path}?${params.toString().replace(/\+/g, '%20')}`;
}

export function breakdownFormRoute(id: string): string {
  return withId(BREAKDOWN_FORM_PATH, id);
}

export function detailingFormRoute(id: string): string {
  return withId(DETAILING_FORM_PATH, id);
}

/** Where the sign screen was opened from: the job form (default) or the rentals lane. */
export type AgreementOrigin = 'rentals';

/** The job's rental agreement sign screen (`id` = the assignment id, like the job form). */
export function agreementSignRoute(id: string, opts?: { from?: AgreementOrigin }): string {
  return withId(AGREEMENT_SIGN_PATH, id, opts?.from ? { from: opts.from } : {});
}

/** The sign screen's way back: the rentals lane for that job, else the job form. */
export function agreementBackRoute(id: string, from: string | null): string {
  if (from === 'rentals') return `/m/rentals?${new URLSearchParams({ jobId: id }).toString().replace(/\+/g, '%20')}`;
  return detailingFormRoute(id);
}

export function recoveryDetailRoute(id: string): string {
  return withId(RECOVERY_DETAIL_PATH, id);
}

export function recoveryJobFormRoute(id: string, opts?: { review?: boolean }): string {
  return withId(RECOVERY_JOB_FORM_PATH, id, opts?.review ? { review: '1' } : {});
}

/** Where a voucher was opened from ("Open voucher" on a job), so it offers the way back. */
export type VoucherOrigin = 'job' | 'recovery';

/** `from`: opened from its detailing job or its recovery job — the voucher offers the way back to it. */
export function voucherFormRoute(id: string | number, opts?: { from?: VoucherOrigin }): string {
  return withId(VOUCHER_FORM_PATH, id, opts?.from ? { from: opts.from } : {});
}

/** SAS statement screen; `ref` is the statement id or `cr-<clientReportId>`. */
export function accidentReportRoute(ref: string): string {
  return withId(ACCIDENT_REPORT_PATH, ref);
}

/** Completed jobs screen (More sheet) — static; the open segment rides `?tab=`. */
export const COMPLETED_PATH = '/m/completed';

export type CompletedSegment = 'jobs' | 'recovery';

export function completedRoute(segment: CompletedSegment): string {
  return `${COMPLETED_PATH}?tab=${segment}`;
}
