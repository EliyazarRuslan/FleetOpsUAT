/** Limousine auto-complete sweep (cron `limousine_auto_complete`): an Assigned
 *  limousine job is marked COMPLETED once 24h have passed since its pickup
 *  (Transfer) or dropoff (Disposal, on end_date). Idempotent — only PENDING
 *  rows are touched, guarded in the UPDATE. */
import { getPool, sql } from '@/lib/db';
import { isAutoCompleteDue, jobCodeOf, tripLinesOf } from '@/lib/limousineTrip';

export interface AutoCompleteResult {
  scanned: number;
  completed: number;
  errors: string[];
}

export async function runLimousineAutoComplete(now: Date = new Date()): Promise<AutoCompleteResult> {
  const pool = await getPool();
  // Limousine jobs carry trip lines in the notes header; the date bound skips
  // anything whose pickup day is not yet over (a pickup is ≥24h past only once
  // its day has ended in any timezone).
  const candidates = await pool.request()
    .input('before', sql.Date, now)
    // start_date as 'YYYY-MM-DD' text (a JS Date of a DATE column is local
    // midnight; toISOString() would give the previous day).
    .query<{ id: string; start_date: string; end_date: string | null; notes: string | null }>(`
      SELECT id, CONVERT(varchar(10), start_date, 23) AS start_date, CONVERT(varchar(10), end_date, 23) AS end_date, notes FROM bookings
      WHERE status = 'PENDING' AND start_date <= @before AND notes LIKE '%Pickup%'
    `);

  const result: AutoCompleteResult = { scanned: candidates.recordset.length, completed: 0, errors: [] };
  for (const row of candidates.recordset) {
    const pickupDate = row.start_date;
    if (!tripLinesOf(row.notes).length || !isAutoCompleteDue(row.notes, pickupDate, now, row.end_date)) continue;
    try {
      const updated = await pool.request()
        .input('id', sql.UniqueIdentifier, row.id)
        .query(`UPDATE bookings SET status = 'COMPLETED', updated_at = GETDATE() WHERE id = @id AND status = 'PENDING'`);
      if (updated.rowsAffected[0]) {
        result.completed += 1;
        console.log(`[limousine-auto-complete] completed job ${jobCodeOf(row.notes) ? `#${jobCodeOf(row.notes)}` : row.id}`);
      }
    } catch (e) {
      result.errors.push(`${row.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return result;
}
