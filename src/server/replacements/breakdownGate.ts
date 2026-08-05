// Replacement-decision gate for recovery/breakdown SRT assignment.
//
// A breakdown case raised through the Command Center BREAKDOWN lane (or from
// mobile /m/recoveries/new) is replicated from an fc_detailing_jobs row, and
// THAT row is where the CCE's replacement Yes/No and the assigned plate live.
// The web tracker, the runner-link modal and the mobile assign sheet all hand
// the case to a CCR/SRT, so they all consult this gate first — same rule as
// the detailing board (see src/lib/replacementGate.ts).
//
// Cases with no source detailing job (raised outside the lane) carry no
// decision, so the gate never blocks them.

import { getReadPool, sql } from '@/lib/db';
import { needsReplacementBeforeCcr } from '@/lib/replacementGate';

/** True when the case's source job is marked NEEDED with no replacement
 *  plate assigned yet — i.e. SRT/CCR assignment must wait. */
export async function breakdownCaseAwaitsReplacement(caseId: string): Promise<boolean> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), caseId)
    .query<{ replacement_decision: string | null; replacement_vehicle: string | null }>(`
      SELECT dj.replacement_decision, dj.replacement_vehicle
      FROM breakdown_cases bc
      LEFT JOIN fc_detailing_jobs dj ON dj.id = bc.source_detailing_job_id
      WHERE bc.id = @id
    `);
  const row = result.recordset[0];
  if (!row) return false;
  return needsReplacementBeforeCcr(row.replacement_decision, row.replacement_vehicle);
}
