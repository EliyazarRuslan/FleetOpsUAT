/**
 * CCE Productivity loader — the window's jobs keyed by creator, plus how many
 * mobile dispatches each CCE sent out.
 *
 * The job query is widened to cover the 30-day sparkline when the window starts
 * later than that; `foldCce` still restricts every other figure to the window.
 */
import sql from 'mssql';
import { getReadPool } from '@/lib/db';
import { foldCce } from '@/lib/managementDashboard/cceFold';
import type { CcePayload, Window } from '@/lib/managementDashboard/types';
import { todaySg } from '@/lib/sgTime';
import { isServiceAccount } from '@/server/people/serviceAccounts';
import { loadJobBasics } from './jobs';

const SPARK_DAYS = 30;

interface DispatchRow {
  email: string | null;
  name: string | null;
  n: number;
}

/** Shift a yyyy-mm-dd by whole days on the UTC calendar. */
function addDays(dateIso: string, days: number): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Non-cancelled dispatches sent in the window, counted by the dispatcher's display name. */
async function loadDispatchCounts(from: string, to: string): Promise<Record<string, number>> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query<DispatchRow>(`
      SELECT u.full_name AS name, LOWER(u.email) AS email, COUNT(*) AS n
      FROM fc_mobile_dispatches d
      LEFT JOIN users u ON u.id = d.dispatched_by_user_id
      WHERE d.dispatched_at >= @from AND d.dispatched_at < DATEADD(day, 1, @to)
        AND d.status <> 'CANCELLED'
      GROUP BY u.full_name, u.email
    `);
  // Keyed by lowercase email AND display name — the fold tries email first,
  // so a CCE resolved through the free-text job_pic still matches by name.
  const counts: Record<string, number> = {};
  for (const row of result.recordset) {
    const n = Number(row.n || 0);
    const email = String(row.email ?? '').trim();
    const name = String(row.name ?? '').trim();
    if (email) counts[email] = (counts[email] ?? 0) + n;
    if (name) counts[name] = (counts[name] ?? 0) + n;
  }
  return counts;
}

/** CCE Productivity payload for a resolved window. */
export async function loadCce(window: Window): Promise<CcePayload> {
  const sparkFrom = addDays(window.to, -(SPARK_DAYS - 1));
  const from = sparkFrom < window.from ? sparkFrom : window.from;
  const [allRows, dispatched] = await Promise.all([
    loadJobBasics(from, window.to),
    loadDispatchCounts(window.from, window.to),
  ]);
  // Jobs raised from test / VAPT / admin logins are not CCE productivity.
  const rows = allRows.filter((row) => !isServiceAccount({ email: row.cceEmail, name: row.cce }));
  return foldCce(rows, window, todaySg(), dispatched);
}
