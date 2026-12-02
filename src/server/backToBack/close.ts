// Closing the loop on a Back-To-Back (context 2026-12-02). An OPEN row means
// replacement A is still owed by the customer. It closes one of three ways:
//   SWAP     — B's job is completed and its Returning of Vehicle visit brought
//              A back (not "replacement kept"): B delivered, A collected.
//   SEPARATE — the office says A was collected some other way; B's job then
//              continues with no replacement.
//   CHAINED  — B's own return became the next Back-To-Back (confirm.ts): the
//              old row closes and the new row carries chain_root_id.
// SWAP / SEPARATE release "A covers <current root>" and send A to Pending QC
// (cover.ts releaseBackToBackCover). Everything here runs on the caller's
// transaction and THROWS on a DB failure so that transaction rolls back.
// R = customer car handed back; A = replacement; B = car collected instead.
import { sql } from '@/lib/db';
import type { BackToBackRecord } from '@/lib/backToBack/types';
import {
  isReturnVehicleScope,
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { recordJobAction } from '@/server/detailing/jobActions';
import { closeCustody } from '@/server/replacements/custody';
import { BACK_TO_BACK_PENDING_QC, releaseBackToBackCover } from './cover';
import { closeBackToBack, openBackToBackByRole, type BackToBackExecutor } from './ledger';
import { hasBackToBackTable } from './schema';
import type { BackToBackWrite } from './writes';

/** B's custody leg note when B goes back to the customer (replacement-return's wording). */
export const DELIVERED_TO_CUSTOMER = 'Delivered to customer';

/** fc_detailing_job_actions widths / fc_back_to_back.closed_by width. */
const REASON_MAX = 500;
const DETAIL_MAX = 400;
const NAME_MAX = 200;

const clip = (s: string, max: number): string => (s.length > max ? s.slice(0, max) : s);

export interface CloseActor {
  /** Display name for closed_by / History. */
  name: string;
  email: string | null;
}

// ── What B's return did with A ───────────────────────────────────────────────

export type ReturnVisitOutcome = 'NO_RETURN' | 'KEPT' | 'COLLECTED';

/**
 * The latest Returning of Vehicle visit that was done (returned or completed,
 * not unsuccessful): A kept with the customer on it, or collected. NO_RETURN
 * when there is none — A was not collected either.
 */
export function returnVisitOutcome(pairs: readonly WorkshopScopePair[]): ReturnVisitOutcome {
  const done = pairs.filter(
    (p) => isReturnVehicleScope(p.scope) && p.unsuccessful !== true && Boolean(p.returnedAt || p.completed === true),
  );
  const last = done.at(-1);
  if (!last) return 'NO_RETURN';
  return last.replacementKeptAt ? 'KEPT' : 'COLLECTED';
}

// ── Shared writes ────────────────────────────────────────────────────────────

/** B goes back to the customer: close its BACK_TO_BACK custody leg on B's job. */
async function deliverB(tx: BackToBackExecutor, row: BackToBackRecord): Promise<BackToBackWrite[]> {
  if (!row.bJobId) return [];
  const rows = await closeCustody(tx, { vehicleNo: row.actualVehicle, jobId: row.bJobId, notes: DELIVERED_TO_CUSTOMER });
  return [{
    kind: 'CUSTODY_CLOSED',
    table: 'fc_vehicle_custody',
    vehicle: row.actualVehicle.trim().toUpperCase(),
    jobId: row.bJobId,
    note: DELIVERED_TO_CUSTOMER,
    rows,
  }];
}

/**
 * A job that no longer has an OPEN row (e.g. after "collected separately")
 * still holds B's BACK_TO_BACK leg until B goes back: close it on the job's
 * full completion. Lock-free read first so a normal Submit (no leg) writes
 * nothing; the purpose filter keeps every other custody leg untouched.
 */
async function deliverBackToBackLegs(tx: BackToBackExecutor, jobId: string): Promise<BackToBackWrite[]> {
  const open = await tx.request()
    .input('job', sql.VarChar(100), jobId)
    .query<{ id: number }>(`
      SELECT id FROM fc_vehicle_custody
      WHERE job_id = @job AND purpose = 'BACK_TO_BACK' AND in_at IS NULL`);
  if (open.recordset.length === 0) return [];
  const closed = await tx.request()
    .input('job', sql.VarChar(100), jobId)
    .input('notes', sql.NVarChar(500), DELIVERED_TO_CUSTOMER)
    .query<{ vehicle_no: string | null }>(`
      UPDATE fc_vehicle_custody
      SET in_at = GETDATE(), notes = COALESCE(@notes, notes)
      OUTPUT INSERTED.vehicle_no
      WHERE job_id = @job AND purpose = 'BACK_TO_BACK' AND in_at IS NULL`);
  const rows = closed.rowsAffected?.[0] ?? 0;
  if (rows === 0) return [];
  return [{
    kind: 'CUSTODY_CLOSED',
    table: 'fc_vehicle_custody',
    vehicle: String(closed.recordset[0]?.vehicle_no ?? '').trim().toUpperCase(),
    jobId,
    note: DELIVERED_TO_CUSTOMER,
    rows,
  }];
}

/** B's job is over (B no longer with GBCR) — its BACK_TO_BACK leg should be closed. */
const B_JOB_FINISHED: ReadonlySet<string> = new Set(['COMPLETED', 'CANCELLED', 'FAILED']);

interface HistoryLine {
  jobId: string;
  reason: string;
  detail: string;
}

async function writeHistory(tx: BackToBackExecutor, lines: readonly HistoryLine[], actor: CloseActor): Promise<BackToBackWrite[]> {
  const writes: BackToBackWrite[] = [];
  for (const line of lines) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- on the caller's transaction: mssql runs one request at a time per transaction connection, so these writes must stay sequential
    await recordJobAction(
      {
        jobId: line.jobId,
        action: 'BACK_TO_BACK',
        reason: clip(line.reason, REASON_MAX),
        detail: clip(line.detail, DETAIL_MAX),
        actorEmail: actor.email,
        actorName: actor.name,
      },
      tx,
    );
    writes.push({ kind: 'HISTORY_RECORDED', table: 'fc_detailing_job_actions', jobId: line.jobId, action: 'BACK_TO_BACK' });
  }
  return writes;
}

/** Same line on the source job and, when there is one, the B job. */
const onBothJobs = (row: BackToBackRecord, reason: string, detail: string): HistoryLine[] => [
  { jobId: row.sourceJobId, reason, detail },
  ...(row.bJobId ? [{ jobId: row.bJobId, reason, detail }] : []),
];

const byName = (actor: CloseActor): string => clip(actor.name.trim() || actor.email?.trim() || 'Unknown', NAME_MAX);

// ── SWAP / SEPARATE ──────────────────────────────────────────────────────────

export interface CloseOpenInput {
  how: 'SWAP' | 'SEPARATE';
  actor: CloseActor;
  /** Office note (SEPARATE). */
  note?: string | null;
}

/**
 * Close an OPEN row as SWAP or SEPARATE: ledger CLOSED, "A covers <current
 * root>" released and A to Pending QC, then SWAP closes B's custody leg
 * (B back with the customer) while SEPARATE drops B's replacement (B stays
 * with GBCR; its return has no replacement stages). History on both jobs.
 * Null — nothing else written — when the row was no longer OPEN.
 */
export async function closeOpenBackToBack(
  tx: BackToBackExecutor,
  row: BackToBackRecord,
  input: CloseOpenInput,
): Promise<BackToBackWrite[] | null> {
  const by = byName(input.actor);
  if (!(await closeBackToBack(tx, row.id, input.how, by))) return null;
  const writes: BackToBackWrite[] = [{ kind: 'LEDGER_ROW_CLOSED', table: 'fc_back_to_back', id: row.id, how: input.how }];

  // The open row's actual vehicle is always A's current root (a chain moves it).
  writes.push(...(await releaseBackToBackCover(tx, { coveringVehicle: row.plannedVehicle, root: row.actualVehicle, by })));

  const A = row.plannedVehicle;
  const B = row.actualVehicle;
  if (input.how === 'SWAP') {
    writes.push(...(await deliverB(tx, row)));
    writes.push(...(await writeHistory(tx, onBothJobs(
      row,
      `Back-To-Back closed: replacement ${A} collected, ${B} handed back`,
      `${A} to ${BACK_TO_BACK_PENDING_QC} · cover for ${B} released`,
    ), input.actor)));
    return writes;
  }

  if (row.bJobId) {
    // A is no longer owed on B's job: drop the decision and the plate/model.
    const dropped = await tx.request()
      .input('id', sql.NVarChar(100), row.bJobId)
      .query<{ status: string | null }>(`
        UPDATE fc_detailing_jobs
        SET replacement_decision = 'NONE', replacement_vehicle = NULL, replacement_vehicle_model = NULL,
            updated_at = GETDATE()
        OUTPUT INSERTED.status
        WHERE id = @id`);
    writes.push({ kind: 'B_JOB_REPLACEMENT_DROPPED', table: 'fc_detailing_jobs', jobId: row.bJobId, rows: dropped.rowsAffected?.[0] ?? 0 });
    // B's job already finished: B is no longer with GBCR, so its leg closes now
    // (otherwise it closes when B's job completes — closeBackToBackOnCompletion).
    const status = String(dropped.recordset?.[0]?.status ?? '').toUpperCase();
    if (B_JOB_FINISHED.has(status)) writes.push(...(await deliverB(tx, row)));
  }
  const note = input.note?.trim();
  writes.push(...(await writeHistory(tx, onBothJobs(
    row,
    `Back-To-Back closed: replacement ${A} collected separately`,
    [note || null, `${A} to ${BACK_TO_BACK_PENDING_QC}`, `${B}'s job continues with no replacement`].filter(Boolean).join(' · '),
  ), input.actor)));
  return writes;
}

// ── SWAP on B's job completion ───────────────────────────────────────────────

export type CompletionClose =
  /** Not a B job with an open row or leg (or the feature is off): normal completion. */
  | { kind: 'NONE' }
  /** No open row, but the job's open BACK_TO_BACK leg closed (B handed back). */
  | { kind: 'B_DELIVERED'; writes: BackToBackWrite[] }
  /** A was not collected on B's return: the row stays OPEN (B's leg closes when B was returned). */
  | { kind: 'STILL_OWED'; id: number; outcome: 'NO_RETURN' | 'KEPT'; writes: BackToBackWrite[] }
  | { kind: 'CLOSED'; id: number; writes: BackToBackWrite[] };

/**
 * Full completion of a job (detailing-reports Submit Job), on the report's
 * transaction: when the job is the B job of an OPEN row and its Returning of
 * Vehicle visit collected A (not kept, and the Submit did not say the
 * replacement stays with the customer), close the row as SWAP. Kept → the row
 * stays OPEN but B's custody leg closes (B was handed back); no return yet →
 * nothing is written. No open row but an open BACK_TO_BACK leg on the job
 * (e.g. after "collected separately") → that leg closes. Feature off, or no
 * row and no leg → nothing (normal completion unchanged).
 */
export async function closeBackToBackOnCompletion(
  tx: BackToBackExecutor,
  input: {
    jobId: string | null | undefined;
    actor: CloseActor;
    /** The Submit itself said "replacement stays with customer" (fallback without a Return press). */
    replacementStaysOut?: boolean;
  },
): Promise<CompletionClose> {
  const jobId = input.jobId?.trim();
  if (!jobId) return { kind: 'NONE' };
  if (!(await hasBackToBackTable(tx))) return { kind: 'NONE' };
  const row = await openBackToBackByRole(jobId, 'b-job', tx);
  if (!row) {
    const writes = await deliverBackToBackLegs(tx, jobId);
    return writes.length > 0 ? { kind: 'B_DELIVERED', writes } : { kind: 'NONE' };
  }

  const job = await tx.request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ workshop_scopes: string | null }>('SELECT workshop_scopes FROM fc_detailing_jobs WHERE id = @id');
  const visits = returnVisitOutcome(normalizeWorkshopScopes(job.recordset[0]?.workshop_scopes ?? null));
  // A Submit that said "replacement stays with customer" stamps no pair, so it
  // overrides the pairs: A is still owed.
  const outcome = input.replacementStaysOut === true ? 'KEPT' : visits;
  if (outcome !== 'COLLECTED') {
    // B's return visit was done: B is back with the customer even though A
    // is still owed, so its leg closes. No return yet: B is still with GBCR.
    const writes = visits === 'NO_RETURN' ? [] : await deliverB(tx, row);
    return { kind: 'STILL_OWED', id: row.id, outcome, writes };
  }

  const writes = await closeOpenBackToBack(tx, row, { how: 'SWAP', actor: input.actor });
  // Locked above under UPDLOCK, so it is still OPEN; null would mean it was not.
  return writes ? { kind: 'CLOSED', id: row.id, writes } : { kind: 'NONE' };
}

// ── CHAINED (from the confirm) ───────────────────────────────────────────────

/**
 * B's return became the next Back-To-Back: close the old row CHAINED and B's
 * custody leg (B handed back to the customer). The cover move "A covers B" →
 * "A covers C" is the confirm's own repoint (R of the new confirm = B).
 * Throws when the row is no longer OPEN so the confirm rolls back.
 */
export async function chainBackToBack(
  tx: BackToBackExecutor,
  p: { row: BackToBackRecord; nextVehicle: string; actor: CloseActor },
): Promise<BackToBackWrite[]> {
  const { row } = p;
  if (!(await closeBackToBack(tx, row.id, 'CHAINED', byName(p.actor)))) {
    throw new Error(`[back-to-back] row ${row.id} is no longer open — cannot chain`);
  }
  const writes: BackToBackWrite[] = [{ kind: 'LEDGER_ROW_CLOSED', table: 'fc_back_to_back', id: row.id, how: 'CHAINED' }];
  writes.push(...(await deliverB(tx, row)));
  const next = p.nextVehicle.trim().toUpperCase();
  writes.push(...(await writeHistory(tx, [{
    jobId: row.sourceJobId,
    reason: `Back-To-Back chained: ${row.actualVehicle} handed back, ${next} collected instead`,
    detail: `Replacement ${row.plannedVehicle} still with ${row.company}, now for ${next}`,
  }], p.actor)));
  return writes;
}
