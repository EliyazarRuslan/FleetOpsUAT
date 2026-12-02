// The source job (R's) as the confirm locks and reads it, and the new job for
// Vehicle B. B's job is a focused insert on the confirm's transaction rather
// than a call into POST /api/detailing: that handler is a web-user request
// path (permission check, slot limits, duplicate/accident/pre-open guards,
// best-effort side effects on the pool) and cannot join a transaction. What
// it shares with POST: the id generator (newDetailingJobId), the customer
// columns a server-side copy may carry (DUPLICATE_COPY_COLUMNS), the
// Wait list slot_order rule and the pair shape (withPairSeqs).
import { randomUUID } from 'crypto';
import { sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import {
  isReturnVehicleScope,
  normalizeWorkshopScopes,
  withPairSeqs,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { DUPLICATE_COPY_COLUMNS } from '@/server/detailing/duplicateJob';

type Executor = { request: () => sql.Request };

/** Customer facts B's job copies from R's job (server-side, never from the client). */
const B_JOB_COPY_KEYS = ['username', 'contactNumber', 'company', 'address', 'jobType', 'jobPic', 'userEmail'] as const;
type CopyKey = (typeof B_JOB_COPY_KEYS)[number];

/** Column names are constants from DUPLICATE_COPY_COLUMNS, never input. */
const COPY_SELECT = B_JOB_COPY_KEYS.map((k) => DUPLICATE_COPY_COLUMNS[k]).join(', ');

export interface SourceJob {
  id: string;
  vehicleNumber: string;
  replacementVehicle: string;
  replacementVehicleModel: string | null;
  detailId: string | null;
  workshopScopes: string | null;
  copy: Record<CopyKey, string | null>;
}

const text = (v: unknown): string | null => {
  const s = v == null ? '' : String(v).trim();
  return s ? s : null;
};

/** R's job under an update lock (held to commit) — the confirm's write target. */
export async function lockSourceJob(tx: Executor, jobId: string): Promise<SourceJob | null> {
  const r = await tx.request()
    .input('id', sql.NVarChar(100), jobId)
    .query<Record<string, unknown>>(`
      SELECT id, vehicle_number, replacement_vehicle, replacement_vehicle_model, detail_id, workshop_scopes,
             ${COPY_SELECT}
      FROM fc_detailing_jobs WITH (UPDLOCK, HOLDLOCK)
      WHERE id = @id`);
  const row = r.recordset[0];
  if (!row) return null;
  const copy = Object.fromEntries(
    B_JOB_COPY_KEYS.map((k) => [k, text(row[DUPLICATE_COPY_COLUMNS[k]])]),
  ) as Record<CopyKey, string | null>;
  return {
    id: String(row.id),
    vehicleNumber: (text(row.vehicle_number) ?? '').toUpperCase(),
    replacementVehicle: (text(row.replacement_vehicle) ?? '').toUpperCase(),
    replacementVehicleModel: text(row.replacement_vehicle_model),
    detailId: text(row.detail_id),
    workshopScopes: typeof row.workshop_scopes === 'string' ? row.workshop_scopes : null,
    copy,
  };
}

export interface BPairInput {
  /** R's pairs — B's visit takes the scope R went in for. */
  sourcePairs: readonly WorkshopScopePair[];
  ccrName: string;
  ccrEmail: string;
  nowIso: string;
}

/** B's visit name when R's job has no non-return visit to copy. */
export const BACK_TO_BACK_FALLBACK_SCOPE = 'Back-To-Back';

/** The visit name B's first visit takes: R's scoped non-return visit, else its
 *  workshop-only visit's workshop, else "Back-To-Back" — never blank (a blank
 *  pair is not outstanding, so B's job would complete on its first Submit). */
function bVisitScope(sourcePairs: readonly WorkshopScopePair[]): string {
  const visits = sourcePairs.filter((x) => !isReturnVehicleScope(x.scope));
  const scoped = visits.find((x) => x.scope?.trim())?.scope?.trim();
  const workshop = visits.find((x) => x.workshop?.trim())?.workshop?.trim();
  return scoped || workshop || BACK_TO_BACK_FALLBACK_SCOPE;
}

/** B's first visit: this CCR's, started and collected now (B is already in
 *  their hands). B goes to GBCR, not a workshop: the visit names no workshop.
 *  Pre-claimed (incentiveClaimedAt): the Back-To-Back visit pays like ONE
 *  return trip, which the confirm claims on R's visit; B's later return is
 *  its own trip. */
export function backToBackBPair(p: BPairInput): WorkshopScopePair {
  return {
    workshop: '',
    scope: bVisitScope(p.sourcePairs),
    ccr: p.ccrName,
    ccrEmail: p.ccrEmail,
    dispatchedAt: p.nowIso,
    startedAt: p.nowIso,
    startedBy: p.ccrName,
    collectedAt: p.nowIso,
    collectedBy: p.ccrName,
    incentiveClaimedAt: p.nowIso,
  };
}

export interface BJobInsert {
  id: string;
  source: SourceJob;
  /** B, as the eligibility list spells it. */
  vehicle: string;
  vehicleModel: string | null;
  pair: WorkshopScopePair;
  jobRef: string | null;
  remarks: string;
}

/**
 * Insert B's job on the transaction: Wait list ("Back-To-Back – pending"),
 * status IN_PROGRESS (its first visit is open — B is in the CCR's hands; the
 * existing scope-completed rule moves it to WORKSHOP when the CCR finishes
 * that visit), replacement A still owed (decision NEEDED), first visit
 * collected by this CCR. Returns the job date used.
 */
export async function insertBackToBackJob(tx: Executor, j: BJobInsert): Promise<string> {
  const date = todaySg();
  const order = await tx.request()
    .input('date', sql.VarChar(10), date)
    .query<{ next_order: number }>(
      "SELECT ISNULL(MAX(slot_order), 0) + 1 AS next_order FROM fc_detailing_jobs WHERE job_date = @date AND time_slot = 'WAITLIST'",
    );
  const scopes = JSON.stringify(withPairSeqs(normalizeWorkshopScopes([j.pair])));
  const c = j.source.copy;
  await tx.request()
    .input('id', sql.VarChar(100), j.id)
    .input('date', sql.VarChar(10), date)
    .input('order', sql.Int, Number(order.recordset[0]?.next_order) || 1)
    .input('veh', sql.NVarChar(50), j.vehicle)
    .input('model', sql.NVarChar(100), j.vehicleModel)
    .input('replVeh', sql.NVarChar(50), j.source.replacementVehicle)
    .input('replModel', sql.NVarChar(255), j.source.replacementVehicleModel)
    .input('rdec', sql.NVarChar(20), 'NEEDED')
    .input('company', sql.NVarChar(200), c.company)
    .input('username', sql.NVarChar(200), c.username)
    .input('contact', sql.NVarChar(255), c.contactNumber)
    .input('address', sql.NVarChar(500), c.address)
    .input('jobType', sql.NVarChar(100), c.jobType)
    .input('pic', sql.NVarChar(100), c.jobPic)
    .input('userEmail', sql.NVarChar(255), c.userEmail)
    .input('remarks', sql.NVarChar(1000), j.remarks.slice(0, 1000))
    .input('detailId', sql.NVarChar(100), j.jobRef)
    .input('scopes', sql.NVarChar(sql.MAX), scopes)
    .input('jobScope', sql.NVarChar(500), j.pair.scope ? j.pair.scope.slice(0, 500) : null)
    .query(`
      INSERT INTO fc_detailing_jobs (
        id, job_date, time_slot, slot_order, status,
        vehicle_number, vehicle_model, replacement_vehicle, replacement_vehicle_model, replacement_decision,
        company, username, contact_number, address, job_type, job_pic, user_email,
        remarks, detail_id, workshop_scopes, job_scope
      ) VALUES (
        @id, @date, 'WAITLIST', @order, 'IN_PROGRESS',
        @veh, @model, @replVeh, @replModel, @rdec,
        @company, @username, @contact, @address, @jobType, @pic, @userEmail,
        @remarks, @detailId, @scopes, @jobScope
      )`);
  return date;
}

/**
 * Dispatch B's job to this CCR (fc_mobile_dispatches, the row that scopes a
 * DETAILING job to its CCR in GET /api/mobile/assignments). Same values as the
 * planner's dispatch upsert on uq_mobile_dispatches_case_user (case_type,
 * case_id, mobile_user_id): an existing row goes back to DISPATCHED, else a
 * new one. No web dispatcher: dispatched_by_user_id stays NULL.
 */
export async function dispatchBackToBackJob(tx: Executor, jobId: string, mobileUserId: string): Promise<void> {
  await tx.request()
    .input('dispatchId', sql.NVarChar(100), randomUUID())
    .input('caseType', sql.NVarChar(32), 'DETAILING')
    .input('caseId', sql.NVarChar(100), jobId)
    .input('user', sql.NVarChar(100), mobileUserId)
    .query(`
      UPDATE fc_mobile_dispatches
      SET status = 'DISPATCHED', dispatched_at = GETDATE(), cancelled_at = NULL, completed_at = NULL, updated_at = GETDATE()
      WHERE case_type = @caseType AND case_id = @caseId AND mobile_user_id = @user;
      IF @@ROWCOUNT = 0
        INSERT INTO fc_mobile_dispatches (
          id, case_type, case_id, mobile_user_id, status, dispatched_at, created_at, updated_at
        ) VALUES (
          @dispatchId, @caseType, @caseId, @user, 'DISPATCHED', GETDATE(), GETDATE(), GETDATE()
        );`);
}
