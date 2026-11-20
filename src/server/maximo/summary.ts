// Read model behind Settings → Maximo Sync (spec 2026-11-20). Read pool only;
// every value is a bound parameter, identifiers and limits come from constants.
import { getReadPool, sql } from '@/lib/db';
import {
  HOLD_CODES, HOLD_REASON, LOG_ACTIONS, SYNC_STATUSES,
  type HoldCode, type LogAction, type SyncStatus,
} from '@/lib/maximo/types';
import { maximoPilotVendorIds, maximoSiteIds, maximoSyncMode, maximoSyncStartAt } from './config';
import { readMaximoSyncState, SYNC_SOURCE } from './syncState';

export interface MaximoSyncSummary {
  mode: 'mock' | 'live'; startAt: string | null; siteIds: string[]; pilotVendorCount: number;
  counts: Record<SyncStatus, number>;
  lastStatusRead: { at: string | null; status: string | null };
  problems: {
    workshopJobId: string; plate: string | null; workshopName: string | null; syncStatus: SyncStatus;
    reason: string; attempts: number; since: string; wonum: string | null;
  }[];
  recent: { id: number; at: string; workshopJobId: string; plate: string | null; action: LogAction; detail: string | null; wonum: string | null }[];
}

type Row = Record<string, unknown>;

const PROBLEM_LIMIT = 100;
const RECENT_LIMIT = 50;
/** Statuses that always need a person; PENDING counts only once it has failed an attempt. */
const PROBLEM_STATUSES = ['HELD', 'FAILED'] as const;
const WAITING = 'Waiting to be sent';

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v ?? ''));
const text = (v: unknown): string | null => (v == null ? null : String(v));
const isHoldCode = (v: unknown): v is HoldCode => (HOLD_CODES as readonly unknown[]).includes(v);
const isLogAction = (v: unknown): v is LogAction => (LOG_ACTIONS as readonly unknown[]).includes(v);
const isSyncStatus = (v: unknown): v is SyncStatus => (SYNC_STATUSES as readonly unknown[]).includes(v);

const COUNTS_SQL = `SELECT sync_status, COUNT(*) AS n FROM fc_maximo_work_orders GROUP BY sync_status`;

/** "Since" is when the problem was first alerted: updated_at moves on every claim, re-hold and status read. */
const PROBLEMS_SQL = `
  SELECT TOP (${PROBLEM_LIMIT}) mw.workshop_job_id, v.vehicle_number AS plate, fv.name AS vendor_name,
         wj.workshop_name, mw.sync_status, mw.hold_code, mw.last_error, mw.attempts, mw.wonum,
         COALESCE(mw.alerted_at, mw.updated_at) AS since_at
  FROM fc_maximo_work_orders mw
  LEFT JOIN workshop_jobs wj ON wj.id = mw.workshop_job_id COLLATE DATABASE_DEFAULT
  LEFT JOIN vehicles v ON v.id = wj.vehicle_id
  LEFT JOIN fc_vendors fv ON fv.id = wj.vendor_id
  WHERE mw.sync_status IN (@held, @failed)
     OR (mw.sync_status = @pending AND mw.attempts >= @minAttempts)
  ORDER BY since_at DESC`;

const RECENT_SQL = `
  SELECT TOP (${RECENT_LIMIT}) l.id, l.at, l.workshop_job_id, v.vehicle_number AS plate, l.action, l.detail, l.wonum
  FROM fc_maximo_sync_log l
  LEFT JOIN workshop_jobs wj ON wj.id = l.workshop_job_id COLLATE DATABASE_DEFAULT
  LEFT JOIN vehicles v ON v.id = wj.vehicle_id
  ORDER BY l.at DESC, l.id DESC`;

/** Holds are logged as `<HOLD_CODE>: <message>`; the code is an identifier, never shown. */
function plainDetail(v: unknown): string | null {
  const d = text(v);
  if (d == null) return null;
  const sep = d.indexOf(': ');
  return sep > 0 && isHoldCode(d.slice(0, sep)) ? d.slice(sep + 2) : d;
}

function reasonFor(r: Row): string {
  if (r.sync_status === 'HELD' && isHoldCode(r.hold_code)) return HOLD_REASON[r.hold_code];
  const err = text(r.last_error)?.trim();
  return err ? err : WAITING;
}

export async function loadMaximoSyncSummary(): Promise<MaximoSyncSummary> {
  const mode = maximoSyncMode();
  if (mode === 'off') throw new Error('maximo sync summary requested while the mode is off');
  const pool = await getReadPool();

  const [countRows, problemRows, recentRows, status] = await Promise.all([
    pool.request().query<Row>(COUNTS_SQL),
    pool.request()
      .input('held', sql.NVarChar(12), PROBLEM_STATUSES[0])
      .input('failed', sql.NVarChar(12), PROBLEM_STATUSES[1])
      .input('pending', sql.NVarChar(12), 'PENDING')
      .input('minAttempts', sql.Int, 1)
      .query<Row>(PROBLEMS_SQL),
    pool.request().query<Row>(RECENT_SQL),
    readMaximoSyncState(SYNC_SOURCE.status),
  ]);

  const counts: Record<SyncStatus, number> = { PENDING: 0, SYNCED: 0, HELD: 0, FAILED: 0 };
  for (const r of countRows.recordset) if (isSyncStatus(r.sync_status)) counts[r.sync_status] = Number(r.n) || 0;

  return {
    mode,
    startAt: maximoSyncStartAt(),
    siteIds: [...maximoSiteIds()],
    pilotVendorCount: maximoPilotVendorIds().length,
    counts,
    lastStatusRead: {
      at: status?.lastSyncedAt ? status.lastSyncedAt.toISOString() : null,
      status: status?.lastStatus ?? null,
    },
    problems: problemRows.recordset.filter((r) => isSyncStatus(r.sync_status)).map((r) => ({
      workshopJobId: String(r.workshop_job_id),
      plate: text(r.plate),
      workshopName: text(r.vendor_name) ?? text(r.workshop_name),
      syncStatus: r.sync_status as SyncStatus,
      reason: reasonFor(r),
      attempts: Number(r.attempts) || 0,
      since: iso(r.since_at),
      wonum: text(r.wonum),
    })),
    recent: recentRows.recordset.filter((r) => isLogAction(r.action)).map((r) => ({
      id: Number(r.id),
      at: iso(r.at),
      workshopJobId: String(r.workshop_job_id),
      plate: text(r.plate),
      action: r.action as LogAction,
      detail: plainDetail(r.detail),
      wonum: text(r.wonum),
    })),
  };
}
