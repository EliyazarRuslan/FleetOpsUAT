// CCE review of a failed visit's pay line in the Timesheet day receipt. The
// $2 (and $12 when eligible) is paid unless deducted; tapping OK records that
// the CCE looked at the failure reason and let it stand. Spec 2026-09-29.
import { getPool, sql } from '@/lib/db';

export interface FailureReviewResult {
  reportId: string;
  /** The receipt day (yyyy-mm-dd) — the audit month and socket refresh use it. */
  date: string;
}

/**
 * Mark one failed pay row reviewed. Scoped to the employee (by email) so a
 * report id from someone else's receipt cannot be reviewed through theirs.
 * Null when there is no unreviewed failed row by that id for that employee.
 */
export async function markFailureReviewed(
  reportId: string,
  email: string,
  byName: string,
): Promise<FailureReviewResult | null> {
  const pool = await getPool();
  const res = await pool
    .request()
    .input('id', sql.NVarChar(100), reportId)
    .input('email', sql.NVarChar(255), email.trim().toLowerCase())
    .input('by', sql.NVarChar(255), byName.slice(0, 255))
    .query<{ id: string; day: string }>(`
      UPDATE dr
      SET failure_reviewed_at = GETDATE(), failure_reviewed_by = @by
      OUTPUT INSERTED.id, CONVERT(varchar(10), INSERTED.detail_date, 23) AS day
      FROM detailing_reports dr
      JOIN mobile_users u ON u.id = dr.mobile_user_id
      WHERE dr.id = @id AND LOWER(u.email) = @email
        AND dr.failed_at IS NOT NULL AND dr.failure_reviewed_at IS NULL
    `);
  const row = res.recordset[0];
  return row ? { reportId: row.id, date: row.day } : null;
}
