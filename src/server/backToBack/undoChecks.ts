// When may the office undo a Back-To-Back? (context 2026-12-02 + progress
// ruling: only while B's job has no visit beyond the Back-To-Back one and is
// not Ready To Return.) "Untouched" is defined here, concretely:
//   1. B's job is not READY_RETURN / COMPLETED / CANCELLED / FAILED;
//   2. it has exactly one visit (the one the confirm created) and that visit
//      was not returned or marked failed;
//   3. nothing beyond "B taken in" is on its records: no dashboard reading
//      other than the customer car's taken-in reading (role USER, stage
//      COLLECTED — filed on the Completed Job / Submit of B's first visit,
//      since its pair is inserted already started — or START, on that first
//      visit or with no visit number), no vehicle condition other than
//      Customer car · In, and no voucher fully signed.
// Trip claims are not checked: B's first visit is inserted pre-claimed (the
// Back-To-Back visit pays like one return trip, claimed on R's visit), so it
// never files one; R's claim stays on undo (R really was delivered).
// The row itself must be OPEN and the latest link of its chain (B's job did
// not start the next Back-To-Back). Reads run on the undo's transaction.
// R = customer car handed back; A = replacement; B = car collected instead.
import { sql } from '@/lib/db';
import { B_JOB_STAGE_KEY } from '@/lib/backToBack/signRules';
import { normalizeWorkshopScopes, withPairSeqs, type WorkshopScopePair } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

type Executor = { request: () => sql.Request };

export type UndoRefusal =
  | 'NOT_FOUND'
  | 'NOT_OPEN'
  | 'CHAINED_INTO'
  | 'B_JOB_MISSING'
  | 'B_JOB_MOVED_ON'
  | 'B_JOB_HAS_MORE_VISITS'
  | 'B_JOB_VOUCHER_USED'
  | 'SOURCE_JOB_CHANGED'
  | 'COVER_CHANGED'
  | 'BUSY';

/** Plain copy, one short sentence each. */
export const UNDO_REFUSAL_MESSAGES: Readonly<Record<UndoRefusal, string>> = {
  NOT_FOUND: 'Back-To-Back not found.',
  NOT_OPEN: 'This Back-To-Back is no longer open. Refresh and try again.',
  CHAINED_INTO: 'The second car’s job already started another Back-To-Back. Undo that one first.',
  B_JOB_MISSING: 'The second car’s job is missing. It cannot be undone here.',
  B_JOB_MOVED_ON: 'The second car’s job has moved on. It can no longer be undone.',
  B_JOB_HAS_MORE_VISITS: 'The second car’s job has another visit. It can no longer be undone.',
  B_JOB_VOUCHER_USED: 'The second car’s voucher has later readings or signatures. It can no longer be undone.',
  SOURCE_JOB_CHANGED: 'The first car’s job has changed since. Fix it by hand.',
  COVER_CHANGED: 'The replacement’s cover has changed since. Fix it by hand.',
  BUSY: 'Someone is updating this job. Try again.',
};

export const UNDO_REFUSAL_STATUS: Readonly<Record<UndoRefusal, 404 | 409>> = {
  NOT_FOUND: 404,
  NOT_OPEN: 409,
  CHAINED_INTO: 409,
  B_JOB_MISSING: 409,
  B_JOB_MOVED_ON: 409,
  B_JOB_HAS_MORE_VISITS: 409,
  B_JOB_VOUCHER_USED: 409,
  SOURCE_JOB_CHANGED: 409,
  COVER_CHANGED: 409,
  BUSY: 409,
};

/** B job statuses that mean it has moved on. */
const B_JOB_DONE_STATUSES: ReadonlySet<string> = new Set(['READY_RETURN', 'COMPLETED', 'CANCELLED', 'FAILED']);

/** Source job statuses an undo cannot reopen from. */
const SOURCE_DEAD_STATUSES: ReadonlySet<string> = new Set(['CANCELLED', 'FAILED']);

export interface VoucherUsage {
  /** Dashboard readings other than the customer car's taken-in reading. */
  readings: number;
  /** Vehicle conditions other than Customer car · In. */
  conditions: number;
  /** Vouchers fully signed. */
  signed: number;
}

export interface LockedJob {
  id: string;
  status: string;
  vehicleNumber: string;
  replacementVehicle: string;
  pairs: WorkshopScopePair[];
}

const up = (v: unknown): string => (v == null ? '' : String(v)).trim().toUpperCase();

/** One job row under an update lock (held to commit), or null. */
export async function lockJob(tx: Executor, jobId: string): Promise<LockedJob | null> {
  const r = await tx.request()
    .input('id', sql.NVarChar(100), jobId)
    .query<Record<string, unknown>>(`
      SELECT id, status, vehicle_number, replacement_vehicle, workshop_scopes
      FROM fc_detailing_jobs WITH (UPDLOCK, HOLDLOCK)
      WHERE id = @id`);
  const row = r.recordset[0];
  if (!row) return null;
  return {
    id: String(row.id),
    status: up(row.status),
    vehicleNumber: up(row.vehicle_number),
    replacementVehicle: up(row.replacement_vehicle),
    pairs: normalizeWorkshopScopes(typeof row.workshop_scopes === 'string' ? row.workshop_scopes : null),
  };
}

/** Pure: why B's job counts as touched, or null when it is untouched. */
export function bJobTouchedReason(job: LockedJob, usage: VoucherUsage): UndoRefusal | null {
  if (B_JOB_DONE_STATUSES.has(job.status)) return 'B_JOB_MOVED_ON';
  if (job.pairs.length > 1) return 'B_JOB_HAS_MORE_VISITS';
  const visit = job.pairs[0];
  if (visit && (visit.returnedAt || visit.unsuccessful === true)) return 'B_JOB_MOVED_ON';
  if (usage.readings > 0 || usage.conditions > 0 || usage.signed > 0) return 'B_JOB_VOUCHER_USED';
  return null;
}

/** Pure: the source job can be reopened (not cancelled/failed, A still its replacement). */
export function sourceJobChanged(job: LockedJob, plannedVehicle: string): boolean {
  return SOURCE_DEAD_STATUSES.has(job.status) || job.replacementVehicle !== up(plannedVehicle);
}

/** One fc_vehicle_readings row, as the undo check reads it. */
export interface ReadingKey {
  role: string | null;
  stage: string | null;
  visitSeq: number | null;
}

/** Stages that record the customer car taken in: COLLECTED (Completed Job / Submit), START (a Start press). */
const TAKEN_IN_STAGES: ReadonlySet<string> = new Set(['START', 'COLLECTED']);

/** Pure: B taken in on its first visit (or a reading with no visit number) — allowed. */
export function isTakenInReading(r: ReadingKey, firstVisitSeq: number): boolean {
  return up(r.role) === 'USER'
    && TAKEN_IN_STAGES.has(up(r.stage))
    && (r.visitSeq == null || r.visitSeq === firstVisitSeq);
}

/** B's first visit number (the pair the confirm inserted). */
export function firstVisitSeq(job: LockedJob): number {
  return withPairSeqs(job.pairs)[0]?.seq ?? 1;
}

/** Every dashboard reading on the job; none when the table is not set up. */
async function readingKeys(tx: Executor, jobId: string): Promise<ReadingKey[]> {
  const r = await tx.request()
    .input('jobId', sql.NVarChar(100), jobId)
    .query<{ role: string | null; stage: string | null; visit_seq: number | null }>(`
      IF OBJECT_ID('fc_vehicle_readings', 'U') IS NOT NULL
        SELECT role, stage, visit_seq FROM fc_vehicle_readings WHERE job_id = @jobId
      ELSE
        SELECT CAST(NULL AS varchar(12)) AS role, CAST(NULL AS varchar(12)) AS stage, CAST(NULL AS int) AS visit_seq
        WHERE 1 = 0;`);
  return r.recordset.map((x) => ({
    role: x.role,
    stage: x.stage,
    visitSeq: x.visit_seq == null ? null : Number(x.visit_seq),
  }));
}

/**
 * What B's job has recorded beyond "B taken in". Tables that are not set up
 * on this database count as empty (deferred name resolution: a skipped IF
 * branch is never compiled).
 */
export async function bJobVoucherUsage(tx: Executor, job: LockedJob): Promise<VoucherUsage> {
  const first = firstVisitSeq(job);
  const readings = (await readingKeys(tx, job.id)).filter((k) => !isTakenInReading(k, first)).length;
  const r = await tx.request()
    .input('jobId', sql.NVarChar(100), job.id)
    .input('inStage', sql.NVarChar(60), B_JOB_STAGE_KEY)
    .query<{ conditions: number; signed: number }>(`
      DECLARE @conditions INT = 0, @signed INT = 0;
      IF OBJECT_ID('fc_vehicle_conditions', 'U') IS NOT NULL
        SELECT @conditions = COUNT(*) FROM fc_vehicle_conditions c
        WHERE (c.job_id = @jobId OR c.voucher_id IN (SELECT f.id FROM fc_vehicle_voucher_forms f WHERE f.job_id = @jobId))
          AND c.section_key <> @inStage;
      IF OBJECT_ID('fc_vehicle_voucher_forms', 'U') IS NOT NULL
        SELECT @signed = COUNT(*) FROM fc_vehicle_voucher_forms WHERE job_id = @jobId AND status = 'SIGNED';
      SELECT @conditions AS conditions, @signed AS signed;`);
  const row = r.recordset[0];
  return { readings, conditions: Number(row?.conditions ?? 0), signed: Number(row?.signed ?? 0) };
}

/**
 * The source job has a mobile reopen request waiting (reopen_status
 * 'PENDING') — the office must settle that first. False when the column is
 * not on this database (read through sp_executesql so a missing column never
 * fails the batch's compile).
 */
export async function sourceReopenPending(tx: Executor, jobId: string): Promise<boolean> {
  const r = await tx.request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ reopen_status: string | null }>(`
      DECLARE @reopen NVARCHAR(20) = NULL;
      IF COL_LENGTH('fc_detailing_jobs', 'reopen_status') IS NOT NULL
        EXEC sp_executesql
          N'SELECT @r = reopen_status FROM fc_detailing_jobs WHERE id = @jid',
          N'@jid NVARCHAR(100), @r NVARCHAR(20) OUTPUT',
          @jid = @id, @r = @reopen OUTPUT;
      SELECT @reopen AS reopen_status;`);
  return up(r.recordset[0]?.reopen_status) === 'PENDING';
}

/** A later Back-To-Back started from B's job (any status but UNDONE): this row is not the latest link. */
export async function chainedInto(tx: Executor, bJobId: string): Promise<boolean> {
  const r = await tx.request()
    .input('jobId', sql.NVarChar(100), bJobId)
    .query<{ id: number }>(`
      SELECT TOP 1 id FROM fc_back_to_back WITH (UPDLOCK, HOLDLOCK)
      WHERE source_job_id = @jobId AND status <> 'UNDONE'`);
  return r.recordset.length > 0;
}

/**
 * The cover is still what the confirm left: A covers B, and R has no cover
 * from another vehicle. Anything else was changed by hand since.
 */
export async function coverUnchanged(
  tx: Executor,
  p: { coveringVehicle: string; currentRoot: string; restoreRoot: string },
): Promise<boolean> {
  const r = await tx.request()
    .input('cover', sql.NVarChar(20), up(p.coveringVehicle))
    .input('current', sql.NVarChar(20), up(p.currentRoot))
    .input('restore', sql.NVarChar(20), up(p.restoreRoot))
    .query<{ covers_current: number; other_on_restore: number }>(`
      SELECT
        (SELECT COUNT(*) FROM fc_replacement_events
          WHERE covering_vehicle = @cover AND root_vehicle = @current AND released_at IS NULL) AS covers_current,
        (SELECT COUNT(*) FROM fc_replacement_events
          WHERE root_vehicle = @restore AND covering_vehicle <> @cover AND released_at IS NULL) AS other_on_restore`);
  const row = r.recordset[0];
  return Number(row?.covers_current ?? 0) > 0 && Number(row?.other_on_restore ?? 0) === 0;
}
