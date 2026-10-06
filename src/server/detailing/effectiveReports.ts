/**
 * "Effective" detailing reports are the rows nobody has amended. An amendment
 * inserts a new row pointing at the old one (supersedes_report_id) and stamps
 * superseded_at on the old row, so the live set is simply the unstamped rows.
 *
 * Every reader of detailing_reports money (day receipt, month grid, auto
 * incentives, claim projection, auto-claim guard) must use this predicate
 * instead of spelling it out, so the rule lives in exactly one place.
 */
const ALIAS = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function effectiveReportPredicate(alias = 'dr'): string {
  if (!ALIAS.test(alias)) throw new Error(`effectiveReportPredicate: bad alias "${alias}"`);
  return `${alias}.superseded_at IS NULL`;
}

export const EFFECTIVE_REPORT_SQL = effectiveReportPredicate('dr');
