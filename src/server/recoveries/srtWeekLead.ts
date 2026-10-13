import { getPool, getReadPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import type { RosterCrewMember, RosterSlot, RosterSlotsToday } from '@/lib/breakdownRoster/types';
import { dutyWeekStart } from '@/lib/breakdownRoster/rotation';
import { slotsForDate } from '@/server/breakdownRoster/slots';

/**
 * "Nombor 1 SRT" — the SRT lead who may distribute open recovery jobs to the
 * rest of the crew from the mobile app (the /api/mobile/recoveries/[id]/assign
 * and lead-action gates read `resolveLeadAccess`).
 *
 * Source of truth, in order:
 *  1. Breakdown Roster — today's Main slot (`fc_breakdown_roster_days`).
 *     Roster-derived leads carry `assignedBy: 'roster'`.
 *  2. Manual nomination (`fc_srt_week_leads`, one row per Monday-start week)
 *     — the CCE fallback for dates with no roster Main.
 *
 * Anyone on today's roster (No. 1, 2, or 3) may assign / pend / cancel from
 * the decision sheet. `isMe` stays No. 1 only — that chip and banner. An SRT
 * who is not rostered today may open a job to read it; that open must not
 * start the job.
 */

/** SQL fragment — role name is a constant, never user input. */
export const SQL_HAS_SRT_ROLE =
  `(u.role = 'srt' OR ',' + COALESCE(u.roles, '') + ',' LIKE '%,srt,%')`;

/** `assignedBy` marker for a lead derived from the Breakdown Roster. */
export const ROSTER_ASSIGNED_BY = 'roster';

export type LeadSource = 'roster' | 'manual';

export interface SrtWeekLead {
  weekStart: string;
  mobileUserId: string;
  webUserId: number | null;
  name: string;
  email: string | null;
  /** Nominating CCE email, or `'roster'` when derived from the roster. */
  assignedBy: string | null;
}

/** Slim slot occupant for API payloads. */
export interface LeadSlotPerson {
  userId: string;
  name: string;
}

export interface LeadSlots {
  main: LeadSlotPerson | null;
  standby2: LeadSlotPerson | null;
  standby3: LeadSlotPerson | null;
}

export interface LeadAccess {
  lead: SrtWeekLead | null;
  /** Caller is the No. 1 this week (roster Main, or manual nominee). */
  isMe: boolean;
  /** No. 1, a rostered standby (No. 2 / No. 3), or the manual nominee. */
  canDispatch: boolean;
  /** Where `lead` came from; null when nobody is lead. */
  source: LeadSource | null;
  /** Today's roster slots (all null when the date has no roster row). */
  slots: LeadSlots;
  /** The Wednesday today's duty week began (roster convention). */
  dutyWeekStart: string;
  /** Caller's own roster slot today, if any. */
  mySlot: RosterSlot | null;
}

/** Monday of the SGT week containing `iso` (yyyy-mm-dd). */
export function mondayOfIso(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = d.getUTCDay(); // 0 = Sunday
  d.setUTCDate(d.getUTCDate() - (dow === 0 ? 6 : dow - 1));
  return d.toISOString().slice(0, 10);
}

/** Monday of the current SGT week as YYYY-MM-DD. */
export function weekStartSg(now: Date = new Date()): string {
  return mondayOfIso(todaySg(now));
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

/** The manually nominated lead for a Monday-start week (fallback path). */
export async function getManualWeekLead(weekStart: string): Promise<SrtWeekLead | null> {
  await ensureTable();
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('ws', sql.Date, weekStart)
    .query<LeadRow>(`
      SELECT TOP 1 week_start, mobile_user_id, web_user_id, name, email, assigned_by
      FROM fc_srt_week_leads WHERE week_start = @ws
    `);
  const row = result.recordset[0];
  return row ? mapRow(row) : null;
}

const EMPTY_SLOTS: LeadSlots = { main: null, standby2: null, standby3: null };

function toSlotPerson(m: RosterCrewMember | null): LeadSlotPerson | null {
  return m ? { userId: m.userId, name: m.name } : null;
}

/** Trim the roster payload to what API consumers need. */
export function slotsOf(roster: RosterSlotsToday | null): LeadSlots {
  if (!roster) return EMPTY_SLOTS;
  return {
    main: toSlotPerson(roster.main),
    standby2: toSlotPerson(roster.standby2),
    standby3: toSlotPerson(roster.standby3),
  };
}

/** Build the lead record from a roster day whose Main slot is filled. */
export function leadFromRoster(roster: RosterSlotsToday): SrtWeekLead | null {
  if (!roster.main) return null;
  return {
    weekStart: roster.dutyWeekStart,
    mobileUserId: roster.main.userId,
    webUserId: null,
    name: roster.main.name,
    email: roster.main.email,
    assignedBy: ROSTER_ASSIGNED_BY,
  };
}

/**
 * Today's roster slots. A missing roster table (DDL not yet run) or query
 * failure is logged and treated as "no roster today" so lead access degrades
 * to the manual nomination instead of locking every SRT out.
 */
async function loadRosterSlots(dateSg: string): Promise<RosterSlotsToday | null> {
  try {
    return await slotsForDate(dateSg);
  } catch (error) {
    console.error('[srtWeekLead] roster lookup failed, falling back to manual nomination:', error);
    return null;
  }
}

/** Roster-derived No. 1 for a date, or null when the date has no roster Main. */
export async function resolveLeadFromRoster(dateSg: string = todaySg()): Promise<SrtWeekLead | null> {
  const roster = await loadRosterSlots(dateSg);
  return roster ? leadFromRoster(roster) : null;
}

/**
 * The lead for a date (defaults to today, SGT): roster Main first, then the
 * manual nomination for that date's Monday-start week.
 */
export async function getWeekLead(dateSg: string = todaySg()): Promise<SrtWeekLead | null> {
  const fromRoster = await resolveLeadFromRoster(dateSg);
  if (fromRoster) return fromRoster;
  return getManualWeekLead(mondayOfIso(dateSg));
}

/** Nominate (or replace) the manual lead for the current SGT week. */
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

interface CallerIdentity {
  id: string;
  email: string;
}

function sameLogin(
  person: { userId: string; email: string | null },
  caller: CallerIdentity,
): boolean {
  if (person.userId.trim() === caller.id.trim()) return true;
  const email = (person.email ?? '').trim().toLowerCase();
  return email.length > 0 && email === caller.email.trim().toLowerCase();
}

/** True when the caller is the No. 1 (mobile id or email). */
export function isNominatedLead(lead: SrtWeekLead, caller: CallerIdentity): boolean {
  return sameLogin({ userId: lead.mobileUserId, email: lead.email }, caller);
}

/** The caller's roster slot today (1 = Main, 2 / 3 = standby), or null. */
export function slotOfCaller(roster: RosterSlotsToday | null, caller: CallerIdentity): RosterSlot | null {
  if (!roster) return null;
  const order: [RosterSlot, RosterCrewMember | null][] = [
    [1, roster.main],
    [2, roster.standby2],
    [3, roster.standby3],
  ];
  const hit = order.find(([, m]) => m != null && sameLogin(m, caller));
  return hit ? hit[0] : null;
}

/**
 * Who may assign / pend / cancel: anyone on today's roster (No. 1, 2, or 3),
 * or the manual nominee when the roster has no Main. `isMe` stays No. 1 only.
 */
export async function resolveLeadAccess(caller: CallerIdentity): Promise<LeadAccess> {
  const today = todaySg();
  const roster = await loadRosterSlots(today);
  const rosterLead = roster ? leadFromRoster(roster) : null;
  const lead = rosterLead ?? (await getManualWeekLead(mondayOfIso(today)));
  const isMe = lead != null && isNominatedLead(lead, caller);
  const mySlot = slotOfCaller(roster, caller);
  return {
    lead,
    isMe,
    canDispatch: isMe || mySlot != null,
    source: lead ? (rosterLead ? 'roster' : 'manual') : null,
    slots: slotsOf(roster),
    dutyWeekStart: roster?.dutyWeekStart ?? dutyWeekStart(today),
    mySlot,
  };
}
