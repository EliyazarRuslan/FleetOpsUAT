// fc_back_to_back row access. Reads run on the read pool; writes run on the
// caller's transaction (the Back-To-Back confirm / close / undo are each one
// write transaction spanning several tables). Every value is a bound parameter.
// Callers check hasBackToBackTable() first.
import { z } from 'zod';
import { getReadPool, sql } from '@/lib/db';
import {
  BACK_TO_BACK_CLOSED_HOW,
  BACK_TO_BACK_LIMITS as L,
  BACK_TO_BACK_REASON_CODES,
  BACK_TO_BACK_STATUSES,
  type BackToBackClosedHow,
  type BackToBackReasonCode,
  type BackToBackRecord,
  type BackToBackStatus,
} from '@/lib/backToBack/types';
import { reasonNeedsText } from '@/lib/backToBack/reasons';
import { sgIsoFromWall, sgWallTime } from '@/server/accidents/sqlTime';

/** A pool, a transaction, or anything else that hands out requests. */
export type BackToBackExecutor = { request: () => sql.Request };

/** DATETIME2 columns come back as SGT wall-time text (style 126), so the
 *  process time zone never shifts them (same convention as accidents/sqlTime). */
const wall = (col: string): string => `CONVERT(varchar(23), ${col}, 126) AS ${col}`;

const COLUMNS = `
  id, source_job_id, source_pair_seq, b_job_id, customer_vehicle, planned_vehicle,
  actual_vehicle, customer_code, company, reason, reason_text, remark, photo_url,
  gps_lat, gps_lng, created_by_mobile_user_id, created_by_name, ${wall('created_at')}, status,
  closed_how, ${wall('closed_at')}, closed_by, chain_root_id, ${wall('undone_at')}, undone_by, undo_reason`;

// ── Row mapper ───────────────────────────────────────────────────────────────

const str = (v: unknown): string => (v == null ? '' : String(v));
const strOrNull = (v: unknown): string | null => (v == null ? null : String(v));
const numOrNull = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** SGT wall time → ISO with an explicit +08:00 offset. Wall text (the SELECT's
 *  CONVERT) gets the offset appended; a Date is taken as the instant it holds. */
function timeOrNull(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : sgIsoFromWall(sgWallTime(v));
  const text = String(v).trim();
  return /(Z|[+-]\d{2}:\d{2})$/.test(text) ? text : sgIsoFromWall(text);
}

export function mapBackToBackRow(r: Record<string, unknown>): BackToBackRecord {
  return {
    id: Number(r.id),
    sourceJobId: str(r.source_job_id),
    sourcePairSeq: Number(r.source_pair_seq),
    bJobId: strOrNull(r.b_job_id),
    customerVehicle: str(r.customer_vehicle),
    plannedVehicle: str(r.planned_vehicle),
    actualVehicle: str(r.actual_vehicle),
    customerCode: strOrNull(r.customer_code),
    company: str(r.company),
    reason: str(r.reason) as BackToBackReasonCode,
    reasonText: strOrNull(r.reason_text),
    remark: strOrNull(r.remark),
    photoUrl: strOrNull(r.photo_url),
    gpsLat: numOrNull(r.gps_lat),
    gpsLng: numOrNull(r.gps_lng),
    createdByMobileUserId: str(r.created_by_mobile_user_id),
    createdByName: str(r.created_by_name),
    createdAt: timeOrNull(r.created_at),
    status: str(r.status) as BackToBackStatus,
    closedHow: strOrNull(r.closed_how) as BackToBackClosedHow | null,
    closedAt: timeOrNull(r.closed_at),
    closedBy: strOrNull(r.closed_by),
    chainRootId: numOrNull(r.chain_root_id),
    undoneAt: timeOrNull(r.undone_at),
    undoneBy: strOrNull(r.undone_by),
    undoReason: strOrNull(r.undo_reason),
  };
}

// ── Insert ───────────────────────────────────────────────────────────────────

/** Stored file URLs must be ours (^/uploads/), with no path traversal (also refuse '..'). */
export const BACK_TO_BACK_PHOTO_URL = /^\/uploads\/[A-Za-z0-9/_.-]+$/;

const plate = z.string().trim().min(1).max(L.plate).transform((v) => v.toUpperCase());
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));
const required = (max: number) => z.string().trim().min(1).max(max);

const newBackToBackSchema = z
  .object({
    sourceJobId: required(L.jobId),
    sourcePairSeq: z.number().int().min(0),
    bJobId: required(L.jobId).nullish().transform((v) => v ?? null),
    customerVehicle: plate,
    plannedVehicle: plate,
    actualVehicle: plate,
    customerCode: text(L.customerCode),
    company: required(L.company),
    reason: z.enum(BACK_TO_BACK_REASON_CODES),
    reasonText: text(L.reasonText),
    remark: text(L.remark),
    photoUrl: z.string().max(L.photoUrl).regex(BACK_TO_BACK_PHOTO_URL).refine((v) => !v.includes('..')).nullish()
      .transform((v) => v ?? null),
    gpsLat: z.number().min(-90).max(90).nullish().transform((v) => v ?? null),
    gpsLng: z.number().min(-180).max(180).nullish().transform((v) => v ?? null),
    createdByMobileUserId: required(L.mobileUserId),
    createdByName: required(L.name),
    chainRootId: z.number().int().positive().nullish().transform((v) => v ?? null),
    /** The phone's uuid for the confirm — a retry with it replays the same row. */
    clientRequestId: z.string().uuid().nullish().transform((v) => v ?? null),
  })
  .refine((v) => !reasonNeedsText(v.reason) || v.reasonText !== null, { path: ['reasonText'], message: 'Other needs text' })
  .refine((v) => v.actualVehicle !== v.customerVehicle && v.actualVehicle !== v.plannedVehicle, {
    path: ['actualVehicle'],
    message: 'B must differ from R and A',
  });

export type NewBackToBack = z.input<typeof newBackToBackSchema>;

/** Insert an OPEN row on the caller's transaction; returns its id. Throws on invalid input. */
export async function insertBackToBack(tx: BackToBackExecutor, row: NewBackToBack): Promise<number> {
  const v = newBackToBackSchema.parse(row);
  const r = await tx.request()
    .input('sourceJobId', sql.NVarChar(L.jobId), v.sourceJobId)
    .input('sourcePairSeq', sql.Int, v.sourcePairSeq)
    .input('bJobId', sql.NVarChar(L.jobId), v.bJobId)
    .input('customerVehicle', sql.NVarChar(L.plate), v.customerVehicle)
    .input('plannedVehicle', sql.NVarChar(L.plate), v.plannedVehicle)
    .input('actualVehicle', sql.NVarChar(L.plate), v.actualVehicle)
    .input('customerCode', sql.NVarChar(L.customerCode), v.customerCode)
    .input('company', sql.NVarChar(L.company), v.company)
    .input('reason', sql.NVarChar(30), v.reason)
    .input('reasonText', sql.NVarChar(L.reasonText), v.reasonText)
    .input('remark', sql.NVarChar(L.remark), v.remark)
    .input('photoUrl', sql.NVarChar(L.photoUrl), v.photoUrl)
    .input('gpsLat', sql.Decimal(9, 6), v.gpsLat)
    .input('gpsLng', sql.Decimal(9, 6), v.gpsLng)
    .input('createdBy', sql.NVarChar(L.mobileUserId), v.createdByMobileUserId)
    .input('createdByName', sql.NVarChar(L.name), v.createdByName)
    .input('chainRootId', sql.Int, v.chainRootId)
    .input('clientRequestId', sql.NVarChar(CLIENT_REQUEST_ID_MAX), v.clientRequestId)
    .query<{ id: number }>(`
      INSERT INTO fc_back_to_back (
        source_job_id, source_pair_seq, b_job_id, customer_vehicle, planned_vehicle, actual_vehicle,
        customer_code, company, reason, reason_text, remark, photo_url, gps_lat, gps_lng,
        created_by_mobile_user_id, created_by_name, created_at, status, chain_root_id, client_request_id)
      OUTPUT INSERTED.id
      VALUES (
        @sourceJobId, @sourcePairSeq, @bJobId, @customerVehicle, @plannedVehicle, @actualVehicle,
        @customerCode, @company, @reason, @reasonText, @remark, @photoUrl, @gpsLat, @gpsLng,
        @createdBy, @createdByName, GETDATE(), 'OPEN', @chainRootId, @clientRequestId)`);
  const id = Number(r.recordset[0]?.id);
  if (!Number.isInteger(id) || id <= 0) throw new Error('[back-to-back] insert returned no id');
  return id;
}

// ── Reads ────────────────────────────────────────────────────────────────────

/** client_request_id column width (a uuid is 36). */
const CLIENT_REQUEST_ID_MAX = 64;

export interface BackToBackRequestHit {
  id: number;
  sourceJobId: string;
  bJobId: string | null;
  /** B as stored on the row — a replay answers with it. */
  actualVehicle: string;
}

/**
 * The row a CCR's earlier confirm with this clientRequestId created (any
 * status), or null. Runs on the confirm's transaction under an update lock, so
 * a concurrent retry waits for the first confirm to commit or roll back.
 */
export async function findBackToBackByClientRequest(
  tx: BackToBackExecutor,
  mobileUserId: string,
  clientRequestId: string,
): Promise<BackToBackRequestHit | null> {
  const user = mobileUserId.trim();
  const req = clientRequestId.trim();
  if (!user || !req || user.length > L.mobileUserId || req.length > CLIENT_REQUEST_ID_MAX) return null;
  const r = await tx.request()
    .input('user', sql.NVarChar(L.mobileUserId), user)
    .input('req', sql.NVarChar(CLIENT_REQUEST_ID_MAX), req)
    .query<{ id: number; source_job_id: string; b_job_id: string | null; actual_vehicle: string | null }>(`
      SELECT TOP 1 id, source_job_id, b_job_id, actual_vehicle FROM fc_back_to_back WITH (UPDLOCK, HOLDLOCK)
      WHERE created_by_mobile_user_id = @user AND client_request_id = @req`);
  const row = r.recordset[0];
  return row
    ? { id: Number(row.id), sourceJobId: String(row.source_job_id), bJobId: strOrNull(row.b_job_id), actualVehicle: str(row.actual_vehicle) }
    : null;
}

const isRowId = (id: number): boolean => Number.isInteger(id) && id > 0;

export async function getBackToBack(id: number): Promise<BackToBackRecord | null> {
  if (!isRowId(id)) return null;
  const pool = await getReadPool();
  const r = await pool.request()
    .input('id', sql.Int, id)
    .query<Record<string, unknown>>(`SELECT ${COLUMNS} FROM fc_back_to_back WHERE id = @id`);
  const row = r.recordset[0];
  return row ? mapBackToBackRow(row) : null;
}

/**
 * On a transaction: find the OPEN row's id WITHOUT locks (a normal job has no
 * row, so a Submit pays one filtered-index seek and takes no update lock), and
 * only when one exists lock it by primary key and re-check it is still OPEN.
 * Locking by id — never a locking scan — keeps the completion hook from
 * deadlocking with undo / office close, which also lock by id.
 */
async function lockOpenRow(tx: BackToBackExecutor, jobId: string, where: string): Promise<BackToBackRecord | null> {
  const r = await tx.request()
    .input('jobId', sql.NVarChar(L.jobId), jobId)
    .query<{ id: number }>(`
      SELECT TOP 1 id FROM fc_back_to_back
      WHERE status = 'OPEN' AND ${where}
      ORDER BY id DESC`);
  const id = Number(r.recordset[0]?.id);
  if (!isRowId(id)) return null;
  const row = await lockBackToBack(tx, id);
  return row?.status === 'OPEN' ? row : null;
}

async function readOpenRow(jobId: string, where: string): Promise<BackToBackRecord | null> {
  const pool = await getReadPool();
  const r = await pool.request()
    .input('jobId', sql.NVarChar(L.jobId), jobId)
    .query<Record<string, unknown>>(`
      SELECT TOP 1 ${COLUMNS} FROM fc_back_to_back
      WHERE status = 'OPEN' AND ${where}
      ORDER BY id DESC`);
  const row = r.recordset[0];
  return row ? mapBackToBackRow(row) : null;
}

/** Fixed WHERE fragments — literals, never input. */
const EITHER_ROLE = '(source_job_id = @jobId OR b_job_id = @jobId)';

/**
 * The OPEN row where the job is the source (R's job) or the B job; newest first.
 * Reads the read pool; pass the confirm/undo transaction to re-check under an
 * update lock (taken by id, only when a row exists) instead.
 */
export async function openBackToBackForJob(
  jobId: string,
  executor?: BackToBackExecutor,
): Promise<BackToBackRecord | null> {
  const id = jobId.trim();
  if (!id || id.length > L.jobId) return null;
  return executor ? lockOpenRow(executor, id, EITHER_ROLE) : readOpenRow(id, EITHER_ROLE);
}

/** How a job is tied to a row: it started the Back-To-Back, or the row created it. */
export type BackToBackJobRole = 'source' | 'b-job';

/** Column per role — fixed literals, never input. */
const ROLE_COLUMN: Readonly<Record<BackToBackJobRole, string>> = { source: 'source_job_id', 'b-job': 'b_job_id' };

/**
 * The OPEN row naming the job in one role only; newest first. 'source' backs
 * the scope's open check (a B job whose own row is still open may start the
 * next Back-To-Back — the chain); 'b-job' finds the row a B job closes on its
 * return or chains from. Read pool by default; a transaction re-checks under
 * an update lock (taken by id, only when a row exists).
 */
export async function openBackToBackByRole(
  jobId: string,
  role: BackToBackJobRole,
  executor?: BackToBackExecutor,
): Promise<BackToBackRecord | null> {
  const id = jobId.trim();
  if (!id || id.length > L.jobId) return null;
  const where = `${ROLE_COLUMN[role]} = @jobId`;
  return executor ? lockOpenRow(executor, id, where) : readOpenRow(id, where);
}

/** One row by id on the caller's transaction, under an update lock (office close / undo). */
export async function lockBackToBack(tx: BackToBackExecutor, id: number): Promise<BackToBackRecord | null> {
  if (!isRowId(id)) return null;
  const r = await tx.request()
    .input('id', sql.Int, id)
    .query<Record<string, unknown>>(`
      SELECT ${COLUMNS} FROM fc_back_to_back WITH (UPDLOCK, HOLDLOCK)
      WHERE id = @id`);
  const row = r.recordset[0];
  return row ? mapBackToBackRow(row) : null;
}

// ── State changes (caller's transaction) ─────────────────────────────────────

const closeSchema = z.object({
  id: z.number().int().positive(),
  how: z.enum(BACK_TO_BACK_CLOSED_HOW),
  by: required(L.name),
});

/** OPEN → CLOSED. False when the row was not OPEN (already closed or undone). */
export async function closeBackToBack(
  tx: BackToBackExecutor,
  id: number,
  how: BackToBackClosedHow,
  by: string,
): Promise<boolean> {
  const v = closeSchema.parse({ id, how, by });
  const r = await tx.request()
    .input('id', sql.Int, v.id)
    .input('how', sql.NVarChar(12), v.how)
    .input('by', sql.NVarChar(L.name), v.by)
    .query(`
      UPDATE fc_back_to_back
      SET status = 'CLOSED', closed_how = @how, closed_at = GETDATE(), closed_by = @by
      WHERE id = @id AND status = 'OPEN'`);
  return (r.rowsAffected?.[0] ?? 0) === 1;
}

const undoSchema = z.object({
  id: z.number().int().positive(),
  by: required(L.name),
  reason: required(L.reasonText),
});

/** OPEN → UNDONE. False when the row was not OPEN. */
export async function markUndone(
  tx: BackToBackExecutor,
  id: number,
  by: string,
  reason: string,
): Promise<boolean> {
  const v = undoSchema.parse({ id, by, reason });
  const r = await tx.request()
    .input('id', sql.Int, v.id)
    .input('by', sql.NVarChar(L.name), v.by)
    .input('reason', sql.NVarChar(L.reasonText), v.reason)
    .query(`
      UPDATE fc_back_to_back
      SET status = 'UNDONE', undone_at = GETDATE(), undone_by = @by, undo_reason = @reason
      WHERE id = @id AND status = 'OPEN'`);
  return (r.rowsAffected?.[0] ?? 0) === 1;
}

// ── Report list ──────────────────────────────────────────────────────────────

export const BACK_TO_BACK_LIST_DEFAULT_LIMIT = 200;
export const BACK_TO_BACK_LIST_MAX_LIMIT = 1000;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const listFilterSchema = z.object({
  status: z.enum(BACK_TO_BACK_STATUSES).optional(),
  /** Created on or after this SGT day (YYYY-MM-DD). */
  from: isoDay.optional(),
  /** Created on or before this SGT day (YYYY-MM-DD). */
  to: isoDay.optional(),
  /** Any of R, A or B. */
  vehicle: z.string().trim().min(1).max(L.plate).transform((v) => v.toUpperCase()).optional(),
  /** Source or B job. */
  jobId: z.string().trim().min(1).max(L.jobId).optional(),
  limit: z.number().int().positive().optional(),
  /** Exact row ids (e.g. chain roots outside the date range). */
  ids: z.array(z.number().int().positive()).max(1000).optional(),
});

export type BackToBackListFilter = z.input<typeof listFilterSchema>;

/** Rows for reports, newest first. Every filter is optional and bound. */
export async function listBackToBack(filter: BackToBackListFilter): Promise<BackToBackRecord[]> {
  const f = listFilterSchema.parse(filter);
  const limit = Math.min(f.limit ?? BACK_TO_BACK_LIST_DEFAULT_LIMIT, BACK_TO_BACK_LIST_MAX_LIMIT);
  const pool = await getReadPool();
  const req = pool.request().input('limit', sql.Int, limit);
  const where: string[] = [];
  if (f.status) {
    req.input('status', sql.NVarChar(12), f.status);
    where.push('status = @status');
  }
  if (f.from) {
    req.input('from', sql.NVarChar(10), f.from);
    where.push('created_at >= CAST(@from AS date)');
  }
  if (f.to) {
    req.input('to', sql.NVarChar(10), f.to);
    where.push('created_at < DATEADD(day, 1, CAST(@to AS date))');
  }
  if (f.vehicle) {
    req.input('vehicle', sql.NVarChar(L.plate), f.vehicle);
    where.push('(customer_vehicle = @vehicle OR planned_vehicle = @vehicle OR actual_vehicle = @vehicle)');
  }
  if (f.jobId) {
    req.input('jobId', sql.NVarChar(L.jobId), f.jobId);
    where.push('(source_job_id = @jobId OR b_job_id = @jobId)');
  }
  if (f.ids && f.ids.length > 0) {
    const names = f.ids.map((id, i) => {
      req.input(`rowId${i}`, sql.Int, id);
      return `@rowId${i}`;
    });
    where.push(`id IN (${names.join(',')})`);
  }
  const r = await req.query<Record<string, unknown>>(`
    SELECT TOP (@limit) ${COLUMNS} FROM fc_back_to_back
    ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY created_at DESC, id DESC`);
  return r.recordset.map(mapBackToBackRow);
}
