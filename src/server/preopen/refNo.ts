// Gapless per-year pre-open refs POC-YYYY-NNNNN (spec 2026-11-02). The counter
// row for the current SGT year is bumped by a MERGE under UPDLOCK + HOLDLOCK
// on the CALLER's transaction (same pattern as the accident incident and
// damage assessment counters): concurrent creates queue on the row, and a
// create that rolls back takes its number with it. Always pass the caller's
// transaction Exec — never a fresh pool request.
import { formatPreopenRef } from '@/lib/preopen/refNo';
import { PreopenError } from './errors';
import { isCheckViolation, type Exec } from './txn';

export async function allocatePreopenRef(exec: Exec): Promise<string> {
  let row: { yr: number; last_no: number } | undefined;
  try {
    const r = await exec().query<{ yr: number; last_no: number }>(`
      MERGE fc_preopen_check_counters WITH (UPDLOCK, HOLDLOCK) AS t
      USING (SELECT CAST(YEAR(GETDATE()) AS SMALLINT) AS yr) AS s ON t.yr = s.yr
      WHEN MATCHED THEN UPDATE SET last_no = t.last_no + 1, updated_at = GETDATE()
      WHEN NOT MATCHED THEN INSERT (yr, last_no) VALUES (s.yr, 1)
      OUTPUT inserted.yr, inserted.last_no;`);
    row = r.recordset[0];
  } catch (error) {
    if (isCheckViolation(error)) {
      throw new PreopenError('SEQUENCE_EXHAUSTED', 'This year’s pre-open check numbers are used up (POC-YYYY-99999)');
    }
    throw error;
  }
  if (!row) throw new Error('Pre-open check counter returned no row');
  return formatPreopenRef(Number(row.yr), Number(row.last_no));
}
