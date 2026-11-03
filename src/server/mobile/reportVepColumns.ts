import type { DetailingExecutor } from '@/server/mobile/detailingReportStore';

const VEP_COLUMNS = ['vep_number', 'replacement_vep_number', 'replacement_fuel_type'] as const;
let vepColumnsReady: boolean | null = null;

/** Test hook — the column check is cached per process. */
export function __resetVepColumnsCache(): void {
  vepColumnsReady = null;
}

/**
 * True once scripts/add-report-vep-columns.ts has run. Checked once per
 * process; while false the VEP / replacement-fuel keys are dropped from the
 * report so submissions keep filing.
 */
export async function hasVepColumns(pool: DetailingExecutor): Promise<boolean> {
  if (vepColumnsReady != null) return vepColumnsReady;
  const res = await pool.request().query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM sys.columns
     WHERE object_id = OBJECT_ID('detailing_reports')
       AND name IN ('vep_number', 'replacement_vep_number', 'replacement_fuel_type')`,
  );
  vepColumnsReady = Number(res.recordset[0]?.n ?? 0) === VEP_COLUMNS.length;
  if (!vepColumnsReady) {
    console.error(
      '[detailing-reports] VEP columns missing — run scripts/add-report-vep-columns.ts; VEP / replacement fuel type not stored',
    );
  }
  return vepColumnsReady;
}
