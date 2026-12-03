// Same Trip link storage. The app never runs this DDL;
// scripts/add-same-trip-column.ts does. The column's presence is the feature
// switch: until hasSameTripColumn() is true every path behaves as before.
// Purely additive: one nullable column + one plain index (no filtered index:
// see scripts/add-global-search-indexes.ts — filtered indexes break writers
// without the right SET options).
import type { sql } from '@/lib/db';

type Executor = { request: () => sql.Request };

/**
 * Each DDL statement waits at most this long for its schema lock. The ALTER
 * needs Sch-M on a busy table: behind a long reader it would otherwise queue
 * every later query on fc_detailing_jobs. On timeout (error 1222) the
 * statement fails — re-run off-peak; every statement is guarded, so re-runs
 * are safe.
 */
export const SAME_TRIP_LOCK_TIMEOUT_MS = 10000;

/** Session-scoped, so every statement carries it (pooled connections may differ). */
const withLockTimeout = (statement: string) => `SET LOCK_TIMEOUT ${SAME_TRIP_LOCK_TIMEOUT_MS};\n${statement}`;

export const SAME_TRIP_DDL: readonly string[] = [
  `IF COL_LENGTH('fc_detailing_jobs', 'same_trip_id') IS NULL
   ALTER TABLE fc_detailing_jobs ADD same_trip_id NVARCHAR(100) NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_fc_detailing_jobs_same_trip_id'
                  AND object_id = OBJECT_ID('fc_detailing_jobs'))
   CREATE INDEX IX_fc_detailing_jobs_same_trip_id ON fc_detailing_jobs (same_trip_id)`,
].map(withLockTimeout);

/** The --print-tsql text for SSMS (SQLCMD mode): header, stop-on-error, one batch per statement. */
export function sameTripPrintTsql(): string {
  return [
    '-- Same Trip link: fc_detailing_jobs.same_trip_id + IX_fc_detailing_jobs_same_trip_id',
    '-- Run OFF-PEAK (the ALTER needs a schema lock on a busy table; each statement',
    `-- gives up after ${SAME_TRIP_LOCK_TIMEOUT_MS / 1000} s with error 1222 - just re-run, every statement is guarded).`,
    '-- Run in SSMS with SQLCMD mode ON (Query > SQLCMD Mode)',
    ':on error exit',
    ...SAME_TRIP_DDL.map((s) => `${s}\nGO`),
  ].join('\n');
}

const TTL_MS = 5 * 60 * 1000;
let cached: { value: boolean; at: number } | null = null;

export function __resetSameTripCache(): void {
  cached = null;
}

/** True once scripts/add-same-trip-column.ts has run. Cached ~5 minutes. */
export async function hasSameTripColumn(executor: Executor): Promise<boolean> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  const r = await executor.request().query<{ ready: number }>(`
    SELECT CASE WHEN COL_LENGTH('fc_detailing_jobs', 'same_trip_id') IS NOT NULL THEN 1 ELSE 0 END AS ready`);
  const value = Number(r.recordset[0]?.ready ?? 0) === 1;
  cached = { value, at: Date.now() };
  return value;
}

/** SELECT-list fragment: the column when it exists, else a typed NULL. */
export const sameTripSelect = (enabled: boolean): string =>
  enabled ? 'same_trip_id' : 'CAST(NULL AS NVARCHAR(100)) AS same_trip_id';
