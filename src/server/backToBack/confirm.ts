// Back-To-Back confirm (context 2026-12-02): on R's Returning of Vehicle visit
// the CCR hands R back, A stays with the customer, and the customer's other
// leased car B is collected instead. ONE write transaction, under a per-job
// applock, re-checks everything the phone was shown (table, scope, open
// Back-To-Back, B's eligibility) and then writes:
//   ledger row OPEN → R's visit returned + A kept + backToBackId → B's job →
//   cover "A covers R" → "A covers B" (pool + availability) → custody leg for
//   B → History on both jobs. On a chain (this job is the B job of an OPEN
//   row) that row closes CHAINED, the earlier B's custody leg closes (handed
//   back) and the new row's chain_root_id points at the chain's first row;
//   the cover move then runs from this job's vehicle (A's current root).
// Any throw rolls the whole thing back; R's job is untouched. The confirm IS
// the Return press for that visit (the phone does not call /return after);
// the trip claim, progress event, socket pushes and audit run after commit
// (afterConfirm.ts). A retry with the same clientRequestId replays the result.
import { getPool, sql } from '@/lib/db';
import { backToBackReasonLine } from '@/lib/backToBack/reasons';
import { BACK_TO_BACK_REFUSALS, BACK_TO_BACK_REFUSAL_MESSAGES, type BackToBackRefusal } from '@/lib/backToBack/scope';
import type { BackToBackReasonCode } from '@/lib/backToBack/types';
import { isReturnVehicleScope, normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { newDetailingJobId } from '@/server/detailing/jobId';
import { ensureJobActionsTable, recordJobAction, type JobActionEntry } from '@/server/detailing/jobActions';
import { nextJobRef } from '@/server/detailing/jobRef';
import { stampVisitReturned, visitCallerOf } from '@/server/detailing/visitReturn';
import { openCustody } from '@/server/replacements/custody';
import { backToBackSourceRemark, backToBackHistory, resolveBackToBackCompany } from './confirmCopy';
import { lockSourceJob, insertBackToBackJob, backToBackBPair, dispatchBackToBackJob } from './bJob';
import { repointBackToBackCover } from './cover';
import { eligibleBackToBackVehicles, normalizePlate } from './eligibility';
import { BACK_TO_BACK_NOT_SET_UP, backToBackRefusalStatus } from './http';
import { backToBackScopeForJob } from './jobScope';
import { chainBackToBack } from './close';
import { findBackToBackByClientRequest, insertBackToBack, openBackToBackByRole } from './ledger';
import { hasBackToBackTable } from './schema';
import type { BackToBackWrite } from './writes';

export type { BackToBackWrite } from './writes';

export interface ConfirmBackToBackInput {
  /** R's job. */
  jobId: string;
  caller: {
    mobileUserId: string;
    email: string;
    fullName: string | null;
    /** History / returnedBy name: users.full_name, else the mobile name, else the email. */
    displayName: string;
  };
  /** B as typed or picked; matched against the eligibility list (spaces and case ignored). */
  plate: string;
  reason: BackToBackReasonCode;
  reasonText: string | null;
  remark: string | null;
  /** Already checked against ^/uploads/ at the boundary (and again by the ledger insert). */
  photoUrl: string | null;
  gps: { lat: number; lng: number } | null;
  /** The phone's uuid for this confirm — a retry with it replays the result. */
  clientRequestId: string;
  /** Same optional major-job claim fields the Return press takes (stamped after commit). */
  majorJobClaim?: string | null;
  numberOfDetail?: number | null;
}

/** Facts the after-commit effects need. */
export interface BackToBackEffects {
  sourceJobId: string;
  sourceJobRef: string | null;
  bJobId: string;
  bJobDate: string;
  visitSeq: number | null;
  claimVisit: boolean;
  returnedScope: string | null;
  customerVehicle: string;
  plannedVehicle: string;
  actualVehicle: string;
  company: string;
  reason: BackToBackReasonCode;
  reasonLine: string;
  nowIso: string;
  majorJobClaim: string | null;
  numberOfDetail: number | null;
}

export interface BackToBackConfirmed {
  ok: true;
  id: number;
  bJobId: string;
  /** B as stored on the ledger row (a replay answers with the stored plate, not the retry's). */
  actualVehicle: string;
  /** True when this was a retry of an earlier confirm (nothing written now). */
  replayed: boolean;
  writes: BackToBackWrite[];
  /** Null on a replay — the original confirm already ran them. */
  effects: BackToBackEffects | null;
}

export type BackToBackConfirmCode =
  | BackToBackRefusal
  | 'BACK_TO_BACK_NOT_SET_UP'
  | 'BUSY'
  | 'REQUEST_ID_REUSED'
  | 'JOB_NOT_FOUND'
  | 'NOT_ELIGIBLE';

export interface BackToBackConfirmRefused {
  ok: false;
  status: number;
  code: BackToBackConfirmCode;
  message: string;
}

export type ConfirmBackToBackResult = BackToBackConfirmed | BackToBackConfirmRefused;

const busy = (): BackToBackConfirmRefused => refuse(409, 'BUSY', 'Someone is updating this job. Try again.');

const refuse = (status: number, code: BackToBackConfirmCode, message: string): BackToBackConfirmRefused => ({
  ok: false, status, code, message,
});

const scopeRefusal = (reason: BackToBackRefusal): BackToBackConfirmRefused =>
  refuse(backToBackRefusalStatus(reason), reason, BACK_TO_BACK_REFUSAL_MESSAGES[reason]);

export function isScopeRefusal(code: string): code is BackToBackRefusal {
  return (BACK_TO_BACK_REFUSALS as readonly string[]).includes(code);
}

const LOCK_TIMEOUT_MS = 5000;

/** Exclusive applock held to the end of the transaction. False when it timed out. */
async function takeLock(tx: sql.Transaction, resource: string): Promise<boolean> {
  const lock = await tx.request()
    .input('resource', sql.NVarChar(255), resource)
    .query<{ result: number }>(`DECLARE @result int;
        EXEC @result=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=${LOCK_TIMEOUT_MS};
        SELECT @result result;`);
  const result = lock.recordset[0]?.result;
  return result !== undefined && result >= 0;
}

/** Best-effort job ref for B's job — the runner link mints one later if this fails. */
async function mintJobRef(): Promise<string | null> {
  try {
    return await nextJobRef('CRSVC');
  } catch (err) {
    console.error('[back-to-back confirm] job ref minting failed:', err);
    return null;
  }
}

async function confirmInTx(tx: sql.Transaction, input: ConfirmBackToBackInput): Promise<ConfirmBackToBackResult> {
  const { jobId, caller } = input;
  // Serialises confirms (and retries) on one job.
  if (!(await takeLock(tx, `back-to-back:${jobId}`))) return busy();

  const replay = await findBackToBackByClientRequest(tx, caller.mobileUserId, input.clientRequestId);
  if (replay) {
    if (replay.sourceJobId !== jobId || !replay.bJobId) {
      return refuse(409, 'REQUEST_ID_REUSED', 'This request was already used for another job.');
    }
    return { ok: true, id: replay.id, bJobId: replay.bJobId, actualVehicle: replay.actualVehicle, replayed: true, writes: [], effects: null };
  }

  const source = await lockSourceJob(tx, jobId);
  if (!source) return refuse(404, 'JOB_NOT_FOUND', 'Job not found');

  const scoped = await backToBackScopeForJob(jobId, { email: caller.email, fullName: caller.fullName }, tx);
  if (!scoped.found) return refuse(404, 'JOB_NOT_FOUND', 'Job not found');
  if (!scoped.scope.allowed) return scopeRefusal(scoped.scope.reason ?? 'NOT_READY_RETURN');

  // Chain: this job is itself the B job of an OPEN row (A still owed). Its
  // return now becoming a Back-To-Back closes that row as CHAINED below.
  const chainedFrom = await openBackToBackByRole(jobId, 'b-job', tx);

  // Serialises two confirms (on different jobs) that pick the same B.
  const wanted = normalizePlate(input.plate);
  if (!(await takeLock(tx, `back-to-back:vehicle:${wanted}`))) return busy();

  const eligibility = await eligibleBackToBackVehicles(jobId, tx);
  const vehicleB = eligibility.vehicles.find((v) => v.plate === wanted);
  if (!vehicleB) {
    return refuse(422, 'NOT_ELIGIBLE', 'This vehicle cannot be collected for Back-To-Back. Pick one from the list.');
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const sourcePairs = normalizeWorkshopScopes(source.workshopScopes);
  const stamp = stampVisitReturned(sourcePairs, visitCallerOf(caller), {
    by: caller.displayName,
    nowIso,
    replacementKept: true,
  });
  if (stamp.kind === 'NO_VISIT') return scopeRefusal('NO_OPEN_VISIT');
  if (stamp.kind === 'NOT_COLLECTED') return scopeRefusal('NOT_COLLECTED');
  if (!isReturnVehicleScope(stamp.pair.scope)) return scopeRefusal('NOT_RETURN_VISIT');

  const R = source.vehicleNumber;
  const A = source.replacementVehicle;
  // B as its source row stores it; normalizePlate is only the matching key.
  const B = vehicleB.storedPlate || vehicleB.plate;
  const company = resolveBackToBackCompany(source.copy.company, eligibility.company, eligibility.customerCode);
  const reasonLine = backToBackReasonLine(input.reason, input.reasonText);
  const bJobId = newDetailingJobId();
  const jobRef = await mintJobRef();
  const writes: BackToBackWrite[] = [];

  const id = await insertBackToBack(tx, {
    sourceJobId: jobId,
    sourcePairSeq: stamp.visitSeq ?? 0,
    bJobId,
    customerVehicle: R,
    plannedVehicle: A,
    actualVehicle: B,
    customerCode: eligibility.customerCode,
    company,
    reason: input.reason,
    reasonText: input.reasonText,
    remark: input.remark,
    photoUrl: input.photoUrl,
    gpsLat: input.gps?.lat ?? null,
    gpsLng: input.gps?.lng ?? null,
    createdByMobileUserId: caller.mobileUserId,
    createdByName: caller.displayName,
    clientRequestId: input.clientRequestId,
    chainRootId: chainedFrom ? (chainedFrom.chainRootId ?? chainedFrom.id) : null,
  });
  writes.push({ kind: 'LEDGER_ROW_INSERTED', table: 'fc_back_to_back', id });

  if (chainedFrom) {
    writes.push(...(await chainBackToBack(tx, {
      row: chainedFrom,
      nextVehicle: B,
      actor: { name: caller.displayName, email: caller.email },
    })));
  }

  const returnPair = { ...stamp.pair, backToBackId: id };
  const pairs = stamp.pairs.map((p, i) => (i === stamp.index ? returnPair : p));
  await tx.request()
    .input('id', sql.NVarChar(100), jobId)
    .input('scopes', sql.NVarChar(sql.MAX), JSON.stringify(pairs))
    .query(`UPDATE fc_detailing_jobs SET workshop_scopes = @scopes, updated_at = GETDATE() WHERE id = @id`);
  writes.push({
    kind: 'SOURCE_VISIT_RETURNED',
    table: 'fc_detailing_jobs',
    jobId,
    pairSeq: stamp.visitSeq,
    returnedAt: nowIso,
    replacementKeptAt: nowIso,
    incentiveClaimedAt: stamp.claimVisit ? nowIso : null,
    backToBackId: id,
  });

  const callerEmail = caller.email.trim().toLowerCase();
  const bJobDate = await insertBackToBackJob(tx, {
    id: bJobId,
    source,
    vehicle: B,
    vehicleModel: vehicleB.model,
    pair: backToBackBPair({ sourcePairs, ccrName: caller.displayName, ccrEmail: callerEmail, nowIso }),
    jobRef,
    remarks: backToBackSourceRemark({ R, A, company, sourceRef: source.detailId }),
  });
  writes.push({ kind: 'B_JOB_CREATED', table: 'fc_detailing_jobs', jobId: bJobId, vehicle: B, replacementVehicle: A, jobRef });

  await dispatchBackToBackJob(tx, bJobId, caller.mobileUserId);
  writes.push({
    kind: 'DISPATCH_CREATED', table: 'fc_mobile_dispatches', caseType: 'DETAILING', caseId: bJobId, mobileUserId: caller.mobileUserId,
  });

  writes.push(...(await repointBackToBackCover(tx, { coveringVehicle: A, fromRoot: R, toRoot: B, by: caller.displayName })));

  const custody = await openCustody(tx, {
    vehicleNo: B,
    driverName: caller.displayName,
    mobileUserId: caller.mobileUserId,
    jobId: bJobId,
    purpose: 'BACK_TO_BACK',
  });
  writes.push({ kind: 'CUSTODY_OPENED', table: 'fc_vehicle_custody', id: custody.id, vehicle: B, jobId: bJobId, existing: custody.existing });

  const history = backToBackHistory({ R, A, B, company, reasonLine, remark: input.remark, sourceJobId: jobId, sourceRef: source.detailId, bJobId, bJobDate });
  for (const entry of history) {
    const row: JobActionEntry = { ...entry, actorEmail: caller.email, actorName: caller.displayName };
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- on the caller's transaction: mssql runs one request at a time per transaction connection, so these writes must stay sequential
    await recordJobAction(row, tx);
    writes.push({ kind: 'HISTORY_RECORDED', table: 'fc_detailing_job_actions', jobId: entry.jobId, action: entry.action });
  }

  return {
    ok: true,
    id,
    bJobId,
    actualVehicle: B,
    replayed: false,
    writes,
    effects: {
      sourceJobId: jobId,
      sourceJobRef: source.detailId,
      bJobId,
      bJobDate,
      visitSeq: stamp.visitSeq,
      claimVisit: stamp.claimVisit,
      returnedScope: stamp.returnedScope,
      customerVehicle: R,
      plannedVehicle: A,
      actualVehicle: B,
      company,
      reason: input.reason,
      reasonLine,
      nowIso,
      majorJobClaim: input.majorJobClaim ?? null,
      numberOfDetail: input.numberOfDetail ?? null,
    },
  };
}

/**
 * Confirm a Back-To-Back. Refusals (scope, eligibility, busy, reused request
 * id, feature off) come back as { ok: false } with nothing written; a DB
 * failure rolls everything back and rethrows.
 */
export async function confirmBackToBack(input: ConfirmBackToBackInput): Promise<ConfirmBackToBackResult> {
  const pool = await getPool();
  if (!(await hasBackToBackTable(pool))) {
    return refuse(503, BACK_TO_BACK_NOT_SET_UP, 'Back-To-Back is not set up yet.');
  }
  // Self-creating History table: make sure it exists before the transaction
  // (DDL stays out of it).
  await ensureJobActionsTable();

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const result = await confirmInTx(tx, input);
    if (result.ok && !result.replayed) await tx.commit();
    else await tx.rollback();
    return result;
  } catch (err) {
    await tx.rollback().catch((rollbackErr) => console.error('[back-to-back confirm] rollback failed:', rollbackErr));
    throw err;
  }
}
