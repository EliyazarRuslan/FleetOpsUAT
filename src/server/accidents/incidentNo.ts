// Gapless per-year incident numbers (spec 2026-10-23 §2.6). The counter row
// for the current SGT year is bumped by a MERGE under UPDLOCK + HOLDLOCK on
// the CALLER's transaction: concurrent creates queue on that row until the
// first commits, and a create that rolls back takes its number with it — so
// numbers are unique and never skipped. GETDATE() is SGT wall time
// (timezone convention), so the year flips at local midnight.
import { formatIncidentNo } from '@/lib/accidents/incidentNo';
import { AccidentError } from './errors';
import type { Exec } from './txn';

const CHECK_VIOLATION = 547;

export async function allocateIncidentNo(exec: Exec): Promise<string> {
  let row: { yr: number; last_no: number } | undefined;
  try {
    const r = await exec().query<{ yr: number; last_no: number }>(`
      MERGE fc_accident_incident_counters WITH (UPDLOCK, HOLDLOCK) AS t
      USING (SELECT CAST(YEAR(GETDATE()) AS SMALLINT) AS yr) AS s ON t.yr = s.yr
      WHEN MATCHED THEN UPDATE SET last_no = t.last_no + 1, updated_at = GETDATE()
      WHEN NOT MATCHED THEN INSERT (yr, last_no) VALUES (s.yr, 1)
      OUTPUT inserted.yr, inserted.last_no;`);
    row = r.recordset[0];
  } catch (error) {
    if (Number((error as { number?: unknown }).number) === CHECK_VIOLATION) {
      throw new AccidentError('SEQUENCE_EXHAUSTED', 'This year’s incident numbers are used up (ACC-YYYY-99999)');
    }
    throw error;
  }
  if (!row) throw new Error('Incident counter returned no row');
  return formatIncidentNo(Number(row.yr), Number(row.last_no));
}
