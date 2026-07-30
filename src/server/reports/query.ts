// Query validation shared by the two report routes.
//
// The download and the dashboard must accept exactly the same window, or a
// dashboard could show a range the xlsx refuses to export. One schema, both
// routes.
import { z } from 'zod';
import { isIsoDate } from './range';

/** Widest window a single report request may span. Keeps one click from
 *  pulling a decade of planner history through the read pool. */
export const MAX_RANGE_DAYS = 400;

const isoDate = z.string().refine(isIsoDate, 'Expected an ISO date (yyyy-mm-dd)');

export const reportRangeSchema = z
  .object({ from: isoDate, to: isoDate })
  .refine((value) => value.from <= value.to, { message: '`from` must not be after `to`' })
  .refine(
    (value) => (Date.parse(`${value.to}T00:00:00Z`) - Date.parse(`${value.from}T00:00:00Z`)) / 86_400_000 <= MAX_RANGE_DAYS,
    { message: `Range must not exceed ${MAX_RANGE_DAYS} days` },
  );

/** Pull `from`/`to` off a request's query string and validate them. */
export function parseReportRange(params: URLSearchParams) {
  return reportRangeSchema.safeParse({
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
  });
}
