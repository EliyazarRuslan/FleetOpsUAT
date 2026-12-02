// Office undo of a Back-To-Back (context 2026-12-02; progress ruling: undo
// rebuilds from the ledger row + the current cover state, never from the
// audit's writes list). ONE write transaction, under applocks on both jobs
// (the confirm's lock names, so a chain confirm on B's job waits):
//   row OPEN → UNDONE · (chain link) the link before it CLOSED/CHAINED → OPEN
//   B's job → CANCELLED + its open dispatch rows cancelled
//   cover "A covers B" → "A covers R" (pool primary + availability re-derived)
//   B's custody leg closed "Undone"
//   R's job → READY_RETURN with A owed: its Back-To-Back visit keeps
//     returnedAt (R really was delivered); replacementKeptAt/By and
//     backToBackId are cleared, so A's return is asked again
//   History on both jobs. Trip claims are not touched: R's return trip
//     claim stays (R really was delivered); B's first visit makes none (it is
//     inserted pre-claimed — the Back-To-Back visit pays like one trip).
// Refusals (see undoChecks.ts) roll back with nothing written; a DB failure
// rolls back and rethrows. Audit runs after commit (the route).
// R = customer car handed back; A = replacement; B = car collected instead.
import { getPool, sql } from '@/lib/db';
import type { BackToBackRecord } from '@/lib/backToBack/types';
import { deriveReplacementInfo } from '@/lib/replacementChain';
import { encodeReplacementReason } from '@/lib/replacementReasons';
import { withPairSeqs, type WorkshopScopePair } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { ensureJobActionsTable, recordJobAction, type JobActionKind } from '@/server/detailing/jobActions';
import { laneRankMoveSetIfKnown } from '@/server/detailing/laneOrder';
import { closeCoverEvents, getOpenCoversOf, recordAssignment } from '@/server/replacements/chain';
import { closeCustody } from '@/server/replacements/custody';
import { BACK_TO_BACK_NOT_SET_UP } from './http';
import { lockBackToBack, markUndone, type BackToBackExecutor } from './ledger';
import { hasBackToBackTable } from './schema';
import {
  bJobTouchedReason,
  bJobVoucherUsage,
  chainedInto,
  coverUnchanged,
  lockJob,
  sourceJobChanged,
  sourceReopenPending,
  UNDO_REFUSAL_MESSAGES,
  UNDO_REFUSAL_STATUS,
  type LockedJob,
  type UndoRefusal,
} from './undoChecks';
import type { BackToBackWrite } from './writes';

/** B's custody leg note, and the released_status on the closed "A covers B" event. */
export const UNDONE_NOTE = 'Undone';
export const UNDONE_RELEASED_STATUS = 'Back-To-Back undone';

const REASON_MAX = 500;
const DETAIL_MAX = 400;
const clip = (s: string, max: number): string => (s.length > max ? s.slice(0, max) : s);

export interface UndoActor {
  name: string;
  email: string;
}

export interface UndoInput {
  id: number;
  reason: string;
  actor: UndoActor;
}

export type UndoResult =
  | { ok: true; row: BackToBackRecord; bJobBefore: string; sourceBefore: string; writes: BackToBackWrite[] }
  | { ok: false; status: number; code: UndoRefusal | typeof BACK_TO_BACK_NOT_SET_UP; message: string };

const refuse = (code: UndoRefusal): UndoResult => ({
  ok: false, status: UNDO_REFUSAL_STATUS[code], code, message: UNDO_REFUSAL_MESSAGES[code],
});

const LOCK_TIMEOUT_MS = 5000;

/** Exclusive applock to the end of the transaction (the confirm's lock names). */
async function takeLock(tx: BackToBackExecutor, resource: string): Promise<boolean> {
  const r = await tx.request()
    .input('resource', sql.NVarChar(255), resource)
    .query<{ result: number }>(`DECLARE @result int;
        EXEC @result=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=${LOCK_TIMEOUT_MS};
        SELECT @result result;`);
  const result = r.recordset[0]?.result;
  return result !== undefined && result >= 0;
}

/** Job ids of the row, read without a lock — only to name the applocks. */
async function peekJobs(tx: BackToBackExecutor, id: number): Promise<{ source: string; b: string | null } | null> {
  const r = await tx.request()
    .input('id', sql.Int, id)
    .query<{ source_job_id: string; b_job_id: string | null }>('SELECT source_job_id, b_job_id FROM fc_back_to_back WHERE id = @id');
  const row = r.recordset[0];
  return row ? { source: String(row.source_job_id), b: row.b_job_id == null ? null : String(row.b_job_id) } : null;
}

// ── Checks ───────────────────────────────────────────────────────────────────

interface Checked {
  row: BackToBackRecord;
  bJob: LockedJob;
  source: LockedJob;
}

async function checkUndo(tx: BackToBackExecutor, id: number): Promise<Checked | UndoRefusal> {
  const ids = await peekJobs(tx, id);
  if (!ids) return 'NOT_FOUND';
  if (!ids.b) return (await lockBackToBack(tx, id))?.status === 'OPEN' ? 'B_JOB_MISSING' : 'NOT_OPEN';
  // B's job first (applock, then its row), then the ledger row — the order
  // collected-separately and the Submit hook use; a chain confirm on B's job
  // takes the same applock before the row.
  if (!(await takeLock(tx, `back-to-back:${ids.b}`))) return 'BUSY';
  if (!(await takeLock(tx, `back-to-back:${ids.source}`))) return 'BUSY';
  const bJob = await lockJob(tx, ids.b);

  const row = await lockBackToBack(tx, id);
  if (!row) return 'NOT_FOUND';
  if (row.status !== 'OPEN') return 'NOT_OPEN';
  if (!bJob || row.bJobId !== ids.b) return 'B_JOB_MISSING';
  if (await chainedInto(tx, ids.b)) return 'CHAINED_INTO';
  const touched = bJobTouchedReason(bJob, await bJobVoucherUsage(tx, bJob));
  if (touched) return touched;

  const source = await lockJob(tx, row.sourceJobId);
  if (!source || sourceJobChanged(source, row.plannedVehicle) || sourceVisitIndex(source.pairs, row) < 0) {
    return 'SOURCE_JOB_CHANGED';
  }
  if (await sourceReopenPending(tx, source.id)) return 'SOURCE_JOB_CHANGED';
  const coverOk = await coverUnchanged(tx, {
    coveringVehicle: row.plannedVehicle, currentRoot: row.actualVehicle, restoreRoot: row.customerVehicle,
  });
  if (!coverOk) return 'COVER_CHANGED';
  return { row, bJob, source };
}

/** The source visit the Back-To-Back stamped: by backToBackId, else by the row's visit number. */
export function sourceVisitIndex(pairs: readonly WorkshopScopePair[], row: Pick<BackToBackRecord, 'id' | 'sourcePairSeq'>): number {
  const byId = pairs.findIndex((p) => p.backToBackId === row.id);
  if (byId >= 0) return byId;
  return withPairSeqs(pairs).findIndex((p) => p.seq === row.sourcePairSeq && Boolean(p.returnedAt));
}

/** Pure: the source visit with A owed again — returnedAt kept, kept-by and the Back-To-Back link cleared. */
export function reopenedSourcePairs(pairs: readonly WorkshopScopePair[], index: number): WorkshopScopePair[] {
  return pairs.map((p, i) => {
    if (i !== index) return p;
    const next = { ...p };
    delete next.replacementKeptAt;
    delete next.replacementKeptBy;
    delete next.backToBackId;
    return next;
  });
}

// ── Writes ───────────────────────────────────────────────────────────────────

/** Undoing a chain link: the link before it (its B job = this row's source) is OPEN again. */
async function reopenPreviousLink(tx: BackToBackExecutor, row: BackToBackRecord): Promise<BackToBackWrite[]> {
  if (row.chainRootId == null) return [];
  const r = await tx.request()
    .input('jobId', sql.NVarChar(100), row.sourceJobId)
    .query<{ id: number }>(`
      UPDATE fc_back_to_back
      SET status = 'OPEN', closed_how = NULL, closed_at = NULL, closed_by = NULL
      OUTPUT INSERTED.id
      WHERE b_job_id = @jobId AND status = 'CLOSED' AND closed_how = 'CHAINED'`);
  return r.recordset.map((x) => ({ kind: 'LEDGER_ROW_REOPENED' as const, table: 'fc_back_to_back' as const, id: Number(x.id) }));
}

async function cancelBJob(tx: BackToBackExecutor, bJob: LockedJob): Promise<BackToBackWrite[]> {
  await tx.request()
    .input('id', sql.NVarChar(100), bJob.id)
    .query(`UPDATE fc_detailing_jobs SET status = 'CANCELLED', updated_at = GETDATE() WHERE id = @id`);
  const d = await tx.request()
    .input('id', sql.NVarChar(100), bJob.id)
    .query(`
      UPDATE fc_mobile_dispatches
      SET status = 'CANCELLED', cancelled_at = GETDATE(), updated_at = GETDATE()
      WHERE case_type = 'DETAILING' AND case_id = @id AND status NOT IN ('COMPLETED', 'CANCELLED')`);
  return [
    { kind: 'B_JOB_CANCELLED', table: 'fc_detailing_jobs', jobId: bJob.id, before: bJob.status || null },
    { kind: 'DISPATCH_CANCELLED', table: 'fc_mobile_dispatches', caseType: 'DETAILING', caseId: bJob.id, rows: d.rowsAffected?.[0] ?? 0 },
  ];
}

/** "A covers B" → "A covers R"; pool primary = earliest open root, availability from every open root. Throws on failure. */
async function restoreCover(tx: BackToBackExecutor, row: BackToBackRecord, by: string): Promise<BackToBackWrite[]> {
  const A = row.plannedVehicle.trim().toUpperCase();
  const B = row.actualVehicle.trim().toUpperCase();
  const R = row.customerVehicle.trim().toUpperCase();
  await closeCoverEvents(tx, A, [B], by, UNDONE_RELEASED_STATUS);
  await recordAssignment(tx, {
    rootVehicle: R,
    coveringVehicle: A,
    replacedVehicle: null,
    reason: encodeReplacementReason('OTHER', `Back-To-Back undone (${B})`),
    source: 'BACK_TO_BACK',
    assignedBy: by,
  });
  const roots = (await getOpenCoversOf(tx, A)).map((o) => o.rootVehicle);
  const open = roots.length > 0 ? roots : [R];
  const info = deriveReplacementInfo(open);
  const pool = await tx.request()
    .input('cover', sql.NVarChar(50), A)
    .input('primary', sql.NVarChar(20), open[0])
    .query(`UPDATE fc_replacement_pool SET replacement_for = @primary, updated_at = GETDATE() WHERE UPPER(vehicle) = @cover`);
  const avail = await tx.request()
    .input('cover', sql.NVarChar(20), A)
    .input('info', sql.NVarChar(255), info)
    .query(`
      UPDATE fc_vehicle_availability SET replacement_info = @info, updated_at = GETDATE()
      WHERE vehicle_no = @cover AND status IN ('Replacement', 'Reserved For Replacement')`);
  return [
    { kind: 'COVER_EVENT_CLOSED', table: 'fc_replacement_events', coveringVehicle: A, rootVehicle: B },
    { kind: 'COVER_EVENT_OPENED', table: 'fc_replacement_events', coveringVehicle: A, rootVehicle: R },
    { kind: 'POOL_REPOINTED', table: 'fc_replacement_pool', vehicle: A, before: null, after: open[0], rows: pool.rowsAffected?.[0] ?? 0 },
    { kind: 'AVAILABILITY_REPOINTED', table: 'fc_vehicle_availability', vehicle: A, before: null, after: info, rows: avail.rowsAffected?.[0] ?? 0 },
  ];
}

/** R's job back to Ready To Return with A owed. The RTR clock keeps its first stamp. */
async function reopenSource(tx: BackToBackExecutor, row: BackToBackRecord, source: LockedJob): Promise<BackToBackWrite> {
  const index = sourceVisitIndex(source.pairs, row);
  const pairs = reopenedSourcePairs(source.pairs, index);
  const moving = source.status !== 'READY_RETURN';
  const rank = moving ? laneRankMoveSetIfKnown({ status: "'READY_RETURN'" }) : '';
  await tx.request()
    .input('id', sql.NVarChar(100), source.id)
    .input('scopes', sql.NVarChar(sql.MAX), JSON.stringify(pairs))
    .query(`
      UPDATE fc_detailing_jobs
      SET status = 'READY_RETURN', workshop_scopes = @scopes,
          ready_return_at = ISNULL(ready_return_at, GETDATE())${rank}, updated_at = GETDATE()
      WHERE id = @id`);
  return {
    kind: 'SOURCE_JOB_REOPENED', table: 'fc_detailing_jobs', jobId: source.id,
    before: source.status || null, pairSeq: withPairSeqs(source.pairs)[index]?.seq ?? null,
  };
}

/** History lines, in write order. */
export function undoHistory(row: BackToBackRecord, reason: string): { jobId: string; action: JobActionKind; reason: string; detail: string }[] {
  const { customerVehicle: R, plannedVehicle: A, actualVehicle: B } = row;
  const bJobId = row.bJobId ?? '';
  return [
    {
      jobId: row.sourceJobId,
      action: 'BACK_TO_BACK',
      reason: clip(`Back-To-Back undone: back to Ready To Return, replacement ${A} still owed`, REASON_MAX),
      detail: clip(`${B}'s job cancelled · ${reason}`, DETAIL_MAX),
    },
    { jobId: bJobId, action: 'JOB_CANCELLED', reason: clip(`Back-To-Back undone: ${reason}`, REASON_MAX), detail: clip(`${R}'s job reopened`, DETAIL_MAX) },
    {
      jobId: bJobId,
      action: 'BACK_TO_BACK',
      reason: clip(`Back-To-Back undone: ${B} job cancelled`, REASON_MAX),
      detail: clip(`Replacement ${A} covers ${R} again · ${reason}`, DETAIL_MAX),
    },
  ];
}

async function writeHistory(tx: BackToBackExecutor, row: BackToBackRecord, reason: string, actor: UndoActor): Promise<BackToBackWrite[]> {
  const writes: BackToBackWrite[] = [];
  for (const line of undoHistory(row, reason)) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- on the caller's transaction: mssql runs one request at a time per transaction connection, so these writes must stay sequential
    await recordJobAction({ ...line, actorEmail: actor.email, actorName: actor.name }, tx);
    writes.push({
      kind: 'HISTORY_RECORDED', table: 'fc_detailing_job_actions', jobId: line.jobId,
      action: line.action === 'JOB_CANCELLED' ? 'JOB_CANCELLED' : 'BACK_TO_BACK',
    });
  }
  return writes;
}

export async function undoInTx(tx: BackToBackExecutor, input: UndoInput): Promise<UndoResult> {
  const checked = await checkUndo(tx, input.id);
  if (typeof checked === 'string') return refuse(checked);
  const { row, bJob, source } = checked;
  const by = clip(input.actor.name.trim() || input.actor.email, 200);

  if (!(await markUndone(tx, row.id, by, input.reason))) return refuse('NOT_OPEN');
  const writes: BackToBackWrite[] = [{ kind: 'LEDGER_ROW_UNDONE', table: 'fc_back_to_back', id: row.id }];
  writes.push(...(await reopenPreviousLink(tx, row)));
  writes.push(...(await cancelBJob(tx, bJob)));
  writes.push(...(await restoreCover(tx, row, by)));
  const custodyRows = await closeCustody(tx, { vehicleNo: row.actualVehicle, jobId: bJob.id, notes: UNDONE_NOTE });
  writes.push({
    kind: 'CUSTODY_CLOSED', table: 'fc_vehicle_custody', vehicle: row.actualVehicle.trim().toUpperCase(),
    jobId: bJob.id, note: UNDONE_NOTE, rows: custodyRows,
  });
  writes.push(await reopenSource(tx, row, source));
  writes.push(...(await writeHistory(tx, row, input.reason, input.actor)));
  return { ok: true, row, bJobBefore: bJob.status, sourceBefore: source.status, writes };
}

/** Undo a Back-To-Back in one transaction. Refusals roll back; a DB failure rolls back and rethrows. */
export async function undoBackToBack(input: UndoInput): Promise<UndoResult> {
  const pool = await getPool();
  if (!(await hasBackToBackTable(pool))) {
    return { ok: false, status: 503, code: BACK_TO_BACK_NOT_SET_UP, message: 'Back-To-Back is not set up yet.' };
  }
  // Self-creating History table: DDL stays out of the transaction.
  await ensureJobActionsTable();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const result = await undoInTx(tx, input);
    if (result.ok) await tx.commit();
    else await tx.rollback();
    return result;
  } catch (err) {
    await tx.rollback().catch((rollbackErr) => console.error('[back-to-back undo] rollback failed:', rollbackErr));
    throw err;
  }
}
