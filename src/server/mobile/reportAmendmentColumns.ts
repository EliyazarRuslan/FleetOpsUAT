import type { DetailingExecutor } from '@/server/mobile/detailingReportStore';

let amendmentColumnsReady: boolean | null = null;

/** Test hook — the column check is cached per process. */
export function __resetAmendmentColumnsCache(): void {
  amendmentColumnsReady = null;
}

/**
 * True once scripts/add-claim-amendments.ts has run. Checked once per
 * process; while false the claim mirror omits the amendment columns, the
 * totals ignore the (absent) superseded predicate and visitSeq is dropped
 * from the report so submissions keep filing.
 */
export async function hasAmendmentColumns(pool: DetailingExecutor): Promise<boolean> {
  if (amendmentColumnsReady != null) return amendmentColumnsReady;
  const res = await pool.request().query<{ ready: number }>(
    `SELECT CASE
       WHEN COL_LENGTH('fc_runner_submissions', 'amendment_count') IS NOT NULL
        AND COL_LENGTH('detailing_reports', 'visit_seq') IS NOT NULL
       THEN 1 ELSE 0 END AS ready`,
  );
  amendmentColumnsReady = Number(res.recordset[0]?.ready ?? 0) === 1;
  if (!amendmentColumnsReady) {
    console.error(
      '[detailing-reports] claim amendment columns missing — run scripts/add-claim-amendments.ts; visit seq and amendment chain not stored',
    );
  }
  return amendmentColumnsReady;
}
