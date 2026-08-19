import { getPool, getReadPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';

/**
 * "Nombor 1 SRT" — the SRT lead for one calendar week (Monday-start, SGT).
 *
 * The CCE nominates the lead from the Command Center Breakdown Jobs panel;
 * while the nomination stands, that SRT may distribute open recovery jobs to
 * the rest of the crew straight from the mobile app (the
 * /api/mobile/recoveries/[id]/assign gate reads this table).
 *
 * One row per week (week_start UNIQUE); re-nominating overwrites the week.
 */

export interface SrtWeekLead {
  weekStart: string;
  mobileUserId: string;
  webUserId: number | null;
  name: string;
  email: string | null;
  assignedBy: string | null;
}

/** Monday of the current SGT week as YYYY-MM-DD. */
export function weekStartSg(now: Date = new Date()): string {
  const iso = todaySg(now);
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = d.getUTCDay(); // 0 = Sunday
  d.setUTCDate(d.getUTCDate() - (dow === 0 ? 6 : dow - 1));
  return d.toISOString().slice(0, 10);
}

let tableEnsured = false;
async function ensureTable(): Promise<void> {
  if (tableEnsured) return;
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_srt_week_leads' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_srt_week_leads (
        id INT IDENTITY(1,1) PRIMARY KEY,
        week_start DATE NOT NULL UNIQUE,
        mobile_user_id NVARCHAR(100) NOT NULL,
        web_user_id INT NULL,
        name NVARCHAR(200) NOT NULL,
        email NVARCHAR(255) NULL,
        assigned_by NVARCHAR(255) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
    END
  `);
  tableEnsured = true;
}

interface LeadRow {
  week_start: Date | string;
  mobile_user_id: string;
  web_user_id: number | null;
  name: string;
  email: string | null;
  assigned_by: string | null;
}

function mapRow(r: LeadRow): SrtWeekLead {
  const ws =
    r.week_start instanceof Date
      ? r.week_start.toISOString().slice(0, 10)
      : String(r.week_start).slice(0, 10);
  return {
    weekStart: ws,
    mobileUserId: r.mobile_user_id,
    webUserId: r.web_user_id,
    name: r.name,
    email: r.email,
    assignedBy: r.assigned_by,
  };
}

/** The nominated lead for the given week (defaults to the current SGT week). */
export async function getWeekLead(weekStart?: string): Promise<SrtWeekLead | null> {
  await ensureTable();
  const ws = weekStart ?? weekStartSg();
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('ws', sql.Date, ws)
    .query<LeadRow>(`
      SELECT TOP 1 week_start, mobile_user_id, web_user_id, name, email, assigned_by
      FROM fc_srt_week_leads WHERE week_start = @ws
    `);
  const row = result.recordset[0];
  return row ? mapRow(row) : null;
}

/** Nominate (or replace) the lead for the current SGT week. */
export async function setWeekLead(lead: {
  mobileUserId: string;
  webUserId: number | null;
  name: string;
  email: string | null;
  assignedBy: string | null;
}): Promise<SrtWeekLead> {
  await ensureTable();
  const ws = weekStartSg();
  const pool = await getPool();
  await pool
    .request()
    .input('ws', sql.Date, ws)
    .input('mid', sql.NVarChar(100), lead.mobileUserId)
    .input('wid', sql.Int, lead.webUserId)
    .input('name', sql.NVarChar(200), lead.name)
    .input('email', sql.NVarChar(255), lead.email)
    .input('by', sql.NVarChar(255), lead.assignedBy)
    .query(`
      IF EXISTS (SELECT 1 FROM fc_srt_week_leads WHERE week_start = @ws)
        UPDATE fc_srt_week_leads
        SET mobile_user_id = @mid, web_user_id = @wid, name = @name,
            email = @email, assigned_by = @by, updated_at = GETDATE()
        WHERE week_start = @ws
      ELSE
        INSERT INTO fc_srt_week_leads (week_start, mobile_user_id, web_user_id, name, email, assigned_by)
        VALUES (@ws, @mid, @wid, @name, @email, @by)
    `);
  return {
    weekStart: ws,
    mobileUserId: lead.mobileUserId,
    webUserId: lead.webUserId,
    name: lead.name,
    email: lead.email,
    assignedBy: lead.assignedBy,
  };
}
