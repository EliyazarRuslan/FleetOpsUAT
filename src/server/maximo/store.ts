// Every SQL read and write on fc_maximo_work_orders / fc_maximo_sync_log.
// Reads use the read pool, writes the write pool (spec §5.6). Money is bound
// as text and cast in SQL, never through a JS number. Every UPDATE that owns a
// log row runs in one transaction with it.
import type { sql as SqlNs } from '@/lib/db';
import { getPool, getReadPool, sql } from '@/lib/db';
import { HELD_RECHECK_MIN, retryDelayMinutes } from '@/lib/maximo/backoff';
import {
  HOLD_CODES, MOCK_ORIGIN, MOCK_WONUM_PREFIX, TERMINAL_WO_STATUSES,
  type HoldCode, type LinkOrigin, type LogAction, type SyncStatus, type WorkOrderRef, type WorkOrderStatus,
} from '@/lib/maximo/types';
import { inWriteTransaction } from '../vendorPortal/txn';
import { approvedSignatureSql } from './signature';

export interface LinkRow {
  workshopJobId: string; syncStatus: SyncStatus; holdCode: HoldCode | null; lastError: string | null;
  attempts: number; desiredSig: string | null; pushedSig: string | null; wonum: string | null; siteid: string | null;
  assetnum: string | null; origin: LinkOrigin | null; mxStatus: string | null; alertedAt: Date | null;
}

type Row = Record<string, unknown>;
type Tx = SqlNs.Transaction;

const MSG_MAX = 1000;
const cut = (message: string): string => message.slice(0, MSG_MAX);
const str = (v: unknown): string | null => (v == null ? null : String(v));
const isHoldCode = (v: unknown): v is HoldCode => (HOLD_CODES as readonly unknown[]).includes(v);

function toLinkRow(r: Row): LinkRow {
  return {
    workshopJobId: String(r.workshop_job_id),
    syncStatus: r.sync_status as SyncStatus,
    holdCode: isHoldCode(r.hold_code) ? r.hold_code : null,
    lastError: str(r.last_error),
    attempts: Number(r.attempts ?? 0),
    desiredSig: str(r.desired_sig),
    pushedSig: str(r.pushed_sig),
    wonum: str(r.wonum),
    siteid: str(r.siteid),
    assetnum: str(r.assetnum),
    origin: r.origin == null ? null : (r.origin as LinkOrigin),
    mxStatus: str(r.mx_status),
    alertedAt: r.alerted_at instanceof Date ? r.alerted_at : null,
  };
}

const LOG_INSERT = `
  INSERT INTO fc_maximo_sync_log (workshop_job_id, action, detail, wonum, sig, actor_user_id)
  VALUES (@id, @action, @detail, @wonum, @sig, @actor)`;

async function writeLog(
  tx: Tx, id: string, action: LogAction,
  extra: { detail?: string | null; wonum?: string | null; sig?: string | null; actor?: number | null } = {},
): Promise<void> {
  await tx.request()
    .input('id', sql.NVarChar(100), id)
    .input('action', sql.VarChar(12), action)
    .input('detail', sql.NVarChar(MSG_MAX), extra.detail == null ? null : cut(extra.detail))
    .input('wonum', sql.NVarChar(30), extra.wonum ?? null)
    .input('sig', sql.VarChar(120), extra.sig ?? null)
    .input('actor', sql.Int, extra.actor ?? null)
    .query(LOG_INSERT);
}

export async function findStaleJobs(opts: {
  startAt: string | null; pilotVendorIds: readonly string[]; limit: number;
}): Promise<{ workshopJobId: string; sig: string | null }[]> {
  const pool = await getReadPool();
  const r = await pool.request()
    .input('startAt', sql.VarChar(19), opts.startAt)
    .input('pilotAll', sql.Int, opts.pilotVendorIds.length === 0 ? 1 : 0)
    .input('pilotIds', sql.NVarChar(sql.MAX), JSON.stringify(opts.pilotVendorIds))
    .input('limit', sql.Int, opts.limit)
    .query<Row>(`
      SELECT TOP (@limit) j.workshop_job_id, j.sig
      FROM (
        SELECT COALESCE(a.workshop_job_id, mw.workshop_job_id COLLATE DATABASE_DEFAULT) AS workshop_job_id,
               a.sig, a.last_approved, mw.desired_sig,
               CASE WHEN mw.workshop_job_id IS NULL THEN 0 ELSE 1 END AS tracked
        FROM (SELECT q.workshop_job_id, ${approvedSignatureSql('group')} AS sig, MAX(q.approved_at) AS last_approved
              FROM quotations q WHERE q.status = 'APPROVED' AND q.workshop_job_id IS NOT NULL
              GROUP BY q.workshop_job_id) a
        FULL OUTER JOIN fc_maximo_work_orders mw ON mw.workshop_job_id COLLATE DATABASE_DEFAULT = a.workshop_job_id
      ) j
      LEFT JOIN workshop_jobs wj ON wj.id = j.workshop_job_id COLLATE DATABASE_DEFAULT
      WHERE ISNULL(j.desired_sig, '') <> ISNULL(j.sig, '')
        AND (j.tracked = 1
             OR (@startAt IS NOT NULL AND j.last_approved >= CAST(@startAt AS DATETIME2)
                 AND (@pilotAll = 1 OR wj.vendor_id COLLATE DATABASE_DEFAULT IN (SELECT value FROM OPENJSON(@pilotIds)))))
      ORDER BY j.workshop_job_id`);
  return r.recordset.map((row) => ({ workshopJobId: String(row.workshop_job_id), sig: str(row.sig) }));
}

export async function markDesired(workshopJobId: string, sig: string | null): Promise<void> {
  const pool = await getPool();
  await pool.request()
    .input('id', sql.NVarChar(100), workshopJobId)
    .input('sig', sql.VarChar(120), sig)
    .query(`
      MERGE fc_maximo_work_orders WITH (HOLDLOCK) AS t
      USING (SELECT @id AS workshop_job_id) AS s ON t.workshop_job_id = s.workshop_job_id
      WHEN MATCHED AND ISNULL(t.desired_sig, '') <> ISNULL(@sig, '') THEN UPDATE SET
        desired_sig = @sig, sync_status = 'PENDING', attempts = 0, next_attempt_at = GETDATE(),
        hold_code = NULL, last_error = NULL, alerted_at = NULL, updated_at = GETDATE()
      WHEN NOT MATCHED THEN INSERT (workshop_job_id, sync_status, desired_sig) VALUES (@id, 'PENDING', @sig);`);
}

export async function claimNext(leaseSeconds: number): Promise<LinkRow | null> {
  const pool = await getPool();
  const r = await pool.request().input('lease', sql.Int, leaseSeconds).query<Row>(`
    WITH due AS (
      SELECT TOP (1) * FROM fc_maximo_work_orders WITH (UPDLOCK, READPAST, ROWLOCK)
      WHERE sync_status IN ('PENDING', 'HELD') AND next_attempt_at <= GETDATE()
        AND (locked_until IS NULL OR locked_until < GETDATE())
      ORDER BY CASE WHEN sync_status = 'PENDING' THEN 0 ELSE 1 END, next_attempt_at, workshop_job_id
    )
    UPDATE due SET locked_until = DATEADD(SECOND, @lease, GETDATE()), attempts = attempts + 1, updated_at = GETDATE()
    OUTPUT INSERTED.*;`);
  const row = r.recordset[0];
  return row ? toLinkRow(row) : null;
}

/**
 * Links a job to its work order. Lock order follows the global rule (src/server/vendorPortal/lifecycle.lock.ts):
 * the link row, then the job's quotations, then the workshop_jobs row last. Only a row with no work order yet is
 * linked; a missing or already-linked row throws, the transaction rolls back and the next attempt updates instead.
 */
export async function saveLink(
  workshopJobId: string,
  link: { wonum: string; siteid: string; assetnum: string; origin: LinkOrigin; backfillQuotations: boolean },
): Promise<void> {
  await inWriteTransaction(async (tx) => {
    const bind = (req: SqlNs.Request) => req
      .input('id', sql.NVarChar(100), workshopJobId)
      .input('wonum', sql.NVarChar(30), link.wonum);
    const linked = await bind(tx.request())
      .input('siteid', sql.NVarChar(20), link.siteid)
      .input('assetnum', sql.NVarChar(50), link.assetnum)
      .input('origin', sql.VarChar(10), link.origin)
      .query<Row>(`UPDATE fc_maximo_work_orders SET wonum = @wonum, siteid = @siteid, assetnum = @assetnum,
                origin = @origin, updated_at = GETDATE()
              OUTPUT INSERTED.workshop_job_id
              WHERE workshop_job_id = @id AND wonum IS NULL`);
    if (!linked.recordset[0]) throw new Error('Link row missing or already linked');
    if (link.backfillQuotations && link.wonum.length <= 30) {
      await bind(tx.request()).query(`UPDATE quotations SET wo_num = @wonum
        WHERE workshop_job_id = @id AND (wo_num IS NULL OR LTRIM(RTRIM(wo_num)) = '')`);
    }
    await bind(tx.request()).query(`UPDATE workshop_jobs SET work_order_number = @wonum
      WHERE id = @id AND (work_order_number IS NULL OR LTRIM(RTRIM(work_order_number)) = '')`);
  }, 'maximo saveLink');
}

export async function markSynced(
  workshopJobId: string,
  pushed: { sig: string; subtotal: string; total: string; action: 'CREATE' | 'ADOPT' | 'UPDATE'; wonum: string },
): Promise<void> {
  await inWriteTransaction(async (tx) => {
    await tx.request()
      .input('id', sql.NVarChar(100), workshopJobId)
      .input('sig', sql.VarChar(120), pushed.sig)
      .input('subtotal', sql.VarChar(24), pushed.subtotal)
      .input('total', sql.VarChar(24), pushed.total)
      .query(`UPDATE fc_maximo_work_orders SET sync_status = 'SYNCED',
                desired_sig = @sig, pushed_sig = @sig,
                pushed_subtotal = CAST(@subtotal AS DECIMAL(12,2)), pushed_total = CAST(@total AS DECIMAL(12,2)),
                pushed_at = GETDATE(), attempts = 0, hold_code = NULL, last_error = NULL,
                locked_until = NULL, alerted_at = NULL, updated_at = GETDATE()
              WHERE workshop_job_id = @id`);
    await writeLog(tx, workshopJobId, pushed.action, { wonum: pushed.wonum, sig: pushed.sig });
  }, 'maximo markSynced');
}

interface Previous { hold_code: unknown; last_error: unknown; alerted_at: unknown }

/** Runs a status-changing UPDATE that returns the row's previous values; null when no such row. */
async function updateReturningPrevious(tx: Tx, sqlText: string, bind: (r: SqlNs.Request) => SqlNs.Request): Promise<Previous | null> {
  const r = await bind(tx.request()).query<Previous>(sqlText);
  return r.recordset[0] ?? null;
}

export async function markHeld(workshopJobId: string, code: HoldCode, message: string): Promise<{ firstAlert: boolean }> {
  const msg = cut(message);
  return inWriteTransaction(async (tx) => {
    const prev = await updateReturningPrevious(tx, `
      UPDATE fc_maximo_work_orders SET sync_status = 'HELD', hold_code = @code, last_error = @msg, attempts = 0,
        next_attempt_at = DATEADD(MINUTE, ${HELD_RECHECK_MIN}, GETDATE()), locked_until = NULL,
        alerted_at = COALESCE(alerted_at, GETDATE()), updated_at = GETDATE()
      OUTPUT DELETED.hold_code, DELETED.last_error, DELETED.alerted_at
      WHERE workshop_job_id = @id`,
    (r) => r.input('id', sql.NVarChar(100), workshopJobId).input('code', sql.VarChar(40), code).input('msg', sql.NVarChar(MSG_MAX), msg));
    if (!prev) return { firstAlert: false };
    if (prev.hold_code !== code || prev.last_error !== msg) await writeLog(tx, workshopJobId, 'HOLD', { detail: `${code}: ${msg}` });
    return { firstAlert: prev.alerted_at == null };
  }, 'maximo markHeld');
}

export async function markRetry(workshopJobId: string, attempts: number, message: string): Promise<void> {
  const msg = cut(message);
  await inWriteTransaction(async (tx) => {
    await tx.request()
      .input('id', sql.NVarChar(100), workshopJobId)
      .input('delay', sql.Int, retryDelayMinutes(attempts))
      .input('msg', sql.NVarChar(MSG_MAX), msg)
      .query(`UPDATE fc_maximo_work_orders SET sync_status = 'PENDING', hold_code = NULL, last_error = @msg,
                next_attempt_at = DATEADD(MINUTE, @delay, GETDATE()), locked_until = NULL, updated_at = GETDATE()
              WHERE workshop_job_id = @id`);
    await writeLog(tx, workshopJobId, 'RETRY', { detail: msg });
  }, 'maximo markRetry');
}

/**
 * Fails the row only while it still wants the signature this attempt was claimed with. When a new approval reset the
 * row during the push (markDesired), it only releases the lease: the row stays pending from zero, no FAIL, no alert.
 * Two guarded writes in one transaction; nothing is read first.
 */
export async function markFailed(
  workshopJobId: string, message: string, claimedSig: string | null,
): Promise<{ firstAlert: boolean }> {
  const msg = cut(message);
  return inWriteTransaction(async (tx) => {
    const prev = await updateReturningPrevious(tx, `
      UPDATE fc_maximo_work_orders SET sync_status = 'FAILED', hold_code = NULL, last_error = @msg, locked_until = NULL,
        alerted_at = COALESCE(alerted_at, GETDATE()), updated_at = GETDATE()
      OUTPUT DELETED.hold_code, DELETED.last_error, DELETED.alerted_at
      WHERE workshop_job_id = @id AND ISNULL(desired_sig, '') = ISNULL(@claimedSig, '')`,
    (r) => r.input('id', sql.NVarChar(100), workshopJobId)
      .input('msg', sql.NVarChar(MSG_MAX), msg)
      .input('claimedSig', sql.VarChar(120), claimedSig));
    if (!prev) {
      await tx.request().input('id', sql.NVarChar(100), workshopJobId)
        .query('UPDATE fc_maximo_work_orders SET locked_until = NULL WHERE workshop_job_id = @id');
      return { firstAlert: false };
    }
    await writeLog(tx, workshopJobId, 'FAIL', { detail: msg });
    return { firstAlert: prev.alerted_at == null };
  }, 'maximo markFailed');
}

export async function requestRetry(workshopJobId: string, actorUserId: number): Promise<boolean> {
  return inWriteTransaction(async (tx) => {
    const r = await tx.request().input('id', sql.NVarChar(100), workshopJobId).query<Row>(`
      UPDATE fc_maximo_work_orders SET sync_status = 'PENDING', attempts = 0, next_attempt_at = GETDATE(),
        hold_code = NULL, last_error = NULL, alerted_at = NULL, updated_at = GETDATE()
      OUTPUT INSERTED.workshop_job_id
      WHERE workshop_job_id = @id`);
    if (!r.recordset[0]) return false;
    await writeLog(tx, workshopJobId, 'REQUEUE', { actor: actorUserId });
    return true;
  }, 'maximo requestRetry');
}

/** Mock mode reads only mock links and live mode only real ones, so neither mode overwrites the other's status. */
const MOCK_LINK_ONLY = 'AND origin = @mockOrigin AND wonum LIKE @mockPattern';
const REAL_LINK_ONLY = 'AND (origin IS NULL OR origin <> @mockOrigin) AND wonum NOT LIKE @mockPattern';

export async function listOpenWorkOrders(limit: number, mode: 'mock' | 'live'): Promise<WorkOrderRef[]> {
  const pool = await getReadPool();
  const req = pool.request()
    .input('limit', sql.Int, limit)
    .input('mockOrigin', sql.VarChar(10), MOCK_ORIGIN)
    .input('mockPattern', sql.NVarChar(30), `${MOCK_WONUM_PREFIX}%`);
  TERMINAL_WO_STATUSES.forEach((status, i) => req.input(`t${i}`, sql.NVarChar(20), status));
  const placeholders = TERMINAL_WO_STATUSES.map((_, i) => `@t${i}`).join(', ');
  const r = await req.query<Row>(`
    SELECT TOP (@limit) wonum, siteid FROM fc_maximo_work_orders
    WHERE wonum IS NOT NULL AND siteid IS NOT NULL AND (mx_status IS NULL OR mx_status NOT IN (${placeholders}))
      ${mode === 'mock' ? MOCK_LINK_ONLY : REAL_LINK_ONLY}
    ORDER BY mx_seen_at, workshop_job_id`);
  return r.recordset.map((row) => ({ wonum: String(row.wonum), siteid: String(row.siteid) }));
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** Singapore wall-clock text. With useUTC:false a Date read from the database carries wall time in its local fields. */
function wallClock(d: Date | null): string | null {
  if (!d || Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export async function saveStatuses(statuses: readonly WorkOrderStatus[]): Promise<number> {
  if (statuses.length === 0) return 0;
  const rows = JSON.stringify(statuses.map((s) => ({
    wonum: s.wonum, siteid: s.siteid, status: s.status, statusAt: wallClock(s.statusAt),
  })));
  const pool = await getPool();
  const r = await pool.request().input('rows', sql.NVarChar(sql.MAX), rows).query<Row>(`
    UPDATE w SET mx_status = s.status, mx_status_at = s.statusAt, mx_seen_at = GETDATE(), updated_at = GETDATE()
    OUTPUT DELETED.mx_status AS old_status, INSERTED.mx_status AS new_status
    FROM fc_maximo_work_orders w
    JOIN OPENJSON(@rows) WITH (wonum NVARCHAR(30), siteid NVARCHAR(20), status NVARCHAR(20), statusAt DATETIME2) s
      ON w.siteid = s.siteid AND w.wonum = s.wonum`);
  return r.recordset.filter((row) => row.old_status !== row.new_status).length;
}
