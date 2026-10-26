// Gapless per-year assessment refs DMG-YYYY-NNNNN (spec 2026-10-26 §8). The
// counter row for the current SGT year is bumped by a MERGE under UPDLOCK +
// HOLDLOCK on the CALLER's transaction (same pattern as the accident incident
// counter): concurrent creates queue on the row, and a create that rolls back
// takes its number with it.
import { DamageBillingError } from './errors';
import { isCheckViolation, type Exec } from './txn';

export const formatAssessmentRef = (year: number, n: number): string =>
  `DMG-${year}-${String(n).padStart(5, '0')}`;

export async function allocateAssessmentRef(exec: Exec): Promise<string> {
  let row: { yr: number; last_no: number } | undefined;
  try {
    const r = await exec().query<{ yr: number; last_no: number }>(`
      MERGE fc_damage_assessment_counters WITH (UPDLOCK, HOLDLOCK) AS t
      USING (SELECT CAST(YEAR(GETDATE()) AS SMALLINT) AS yr) AS s ON t.yr = s.yr
      WHEN MATCHED THEN UPDATE SET last_no = t.last_no + 1, updated_at = GETDATE()
      WHEN NOT MATCHED THEN INSERT (yr, last_no) VALUES (s.yr, 1)
      OUTPUT inserted.yr, inserted.last_no;`);
    row = r.recordset[0];
  } catch (error) {
    if (isCheckViolation(error)) {
      throw new DamageBillingError('SEQUENCE_EXHAUSTED', 'This year’s assessment numbers are used up (DMG-YYYY-99999)');
    }
    throw error;
  }
  if (!row) throw new Error('Assessment counter returned no row');
  return formatAssessmentRef(Number(row.yr), Number(row.last_no));
}
