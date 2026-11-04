// Send prep actions to a workshop job (spec 2026-11-02 §5, plan Task 3.6),
// copied from damage billing's startWorkshopJob (vehicleFollowUp.ts):
//   1. precheck outside any transaction: header, row version, not terminal,
//      every picked action on the check, OPEN / IN_PROGRESS and not already at
//      a workshop; the vehicle's active job read (an active job → 409
//      WORKSHOP_ACTIVE with its id, before the claim, so the drawer's version
//      survives and "Link to job <id>" can resend at once);
//   2. CLAIM: the check row WITH (UPDLOCK, HOLDLOCK), version and selection
//      re-checked, then row_version bumped — a racing second send loses here,
//      before any job is opened;
//   3. act with NO pre-open lock held: checkInWorkshopJob (one active job per
//      vehicle; it moves the vehicle to WORKSHOP through changeVehicleStatus).
//      A job opened meanwhile (ACTIVE after the claim) → 409 WORKSHOP_ACTIVE
//      carrying the post-claim rowVersion too: the claim moved the version, so
//      "Link to job <id>" resends with that one instead of the drawer's;
//   4. STAMP (best-effort, logged): workshop_job_id on the picked actions, OPEN
//      ones → IN_PROGRESS, the check bumped with its recomputed status and the
//      WORKSHOP (+ STATUS) events — one transaction, no version check, so a
//      created job is never lost to a later edit;
//   5. release to the vendor when one was picked (never fails the call).
// `linkJobId` (the active job offered by WORKSHOP_ACTIVE) only stamps: no job
// is created and no vendor released.
import { sql } from '@/lib/db';
import { workshopSendSchema, type WorkshopSendInput } from '@/lib/preopen/actionSchemas';
import { statusAfterActions } from '@/lib/preopen/lifecycle';
import type { ActionCategory, ActionStatus } from '@/lib/preopen/types';
import { logActionAudit } from '@/server/audit';
import { assignVendor, ReleaseError, type ReleaseResult } from '@/server/vendorPortal/release';
import { checkInWorkshopJob, type WorkshopRepairType } from '@/server/workshop/checkIn';
import { rows } from '@/server/vendorPortal/sqlRows';
import type { AuthUser } from '@/types/auth';
import { assertOpenCheck, parse } from './actions';
import { getCheckDetail, type PreopenCheckDetail } from './detail';
import { PreopenError } from './errors';
import { recordPreopenEvent } from './events';
import { readActions, readHeader, type PreopenActionRow, type PreopenCheckHeader } from './rows';
import { hasPreopenQcSchema } from './schema';
import { inPreopenTransaction, type Exec } from './txn';

type Pool = { request: () => sql.Request };
export type WorkshopActor = Pick<AuthUser, 'userId' | 'email' | 'fullName'>;

export type VendorOutcome = { ok: true; result: ReleaseResult } | { ok: false; error: string } | null;

export interface WorkshopSent {
  check: PreopenCheckDetail;
  workshopJobId: string;
  vendor: VendorOutcome;
}

export const WORKSHOP_NOTES_MAX = 500;
const SENDABLE: readonly ActionStatus[] = ['OPEN', 'IN_PROGRESS'];
/** Mirrors WORKSHOP_TERMINAL_STATUSES (src/server/workshop/findActiveWorkshopJob.ts, Prisma-bound). */
const TERMINAL_JOB_SQL = `'COMPLETED', 'CANCELLED'`;

// ---------------------------------------------------------------- pure

/** BODY_WORK when every picked action is bodywork, else GENERAL_REPAIR. */
export function repairTypeFor(actions: readonly Pick<PreopenActionRow, 'category'>[]): WorkshopRepairType {
  const bodywork: ActionCategory = 'BODYWORK';
  return actions.length > 0 && actions.every((a) => a.category === bodywork) ? 'BODY_WORK' : 'GENERAL_REPAIR';
}

/** `Pre-open <ref>: <label>; <label>…`, at most 500 characters. */
export function workshopNotes(ref: string, actions: readonly Pick<PreopenActionRow, 'label'>[]): string {
  const full = `Pre-open ${ref}: ${actions.map((a) => a.label).join('; ')}`;
  return full.length <= WORKSHOP_NOTES_MAX ? full : `${full.slice(0, WORKSHOP_NOTES_MAX - 1)}…`;
}

/** The picked actions (in check order), or BAD_STATUS when any is not sendable. */
export function pickActions(actions: readonly PreopenActionRow[], ids: readonly string[]): PreopenActionRow[] {
  const wanted = new Set(ids.map((i) => i.toLowerCase()));
  const picked = actions.filter((a) => wanted.has(a.id.toLowerCase()));
  if (picked.length !== wanted.size) throw new PreopenError('BAD_STATUS', 'An action is not on this pre-open check');
  const stuck = picked.find((a) => !SENDABLE.includes(a.status) || a.workshopJobId !== null);
  if (stuck) {
    const why = stuck.workshopJobId !== null ? `is already at workshop job ${stuck.workshopJobId}` : `is ${stuck.status}`;
    throw new PreopenError('BAD_STATUS', `"${stuck.label}" ${why}`);
  }
  return picked;
}

// ---------------------------------------------------------------- reads

interface ActiveJob {
  id: string;
  status: string;
  workshopName: string;
}

/** The plate's newest non-terminal workshop job (plates compared without spaces, upper case). */
async function findActiveJob(pool: Pool, plate: string): Promise<ActiveJob | null> {
  const r = rows(await pool.request().input('plate', sql.NVarChar(50), plate).query(`
    SELECT TOP 1 w.id, w.status, w.workshop_name
    FROM workshop_jobs w
    JOIN vehicles v ON v.id = w.vehicle_id
    WHERE UPPER(REPLACE(v.vehicle_number, ' ', '')) = @plate AND w.status NOT IN (${TERMINAL_JOB_SQL})
    ORDER BY w.checked_in_at DESC`))[0];
  return r ? { id: String(r.id), status: String(r.status ?? ''), workshopName: String(r.workshop_name ?? '') } : null;
}

const activeError = (plate: string, job: ActiveJob): PreopenError => new PreopenError(
  'WORKSHOP_ACTIVE',
  `${plate} already has an active job at ${job.workshopName} (status: ${job.status})`,
  undefined, { workshopJobId: job.id },
);

// ---------------------------------------------------------------- claim / stamp

/** Under the check lock: version, status and selection re-checked, then row_version bumped. */
async function claim(id: string, data: WorkshopSendInput): Promise<void> {
  await inPreopenTransaction(async (exec) => {
    assertOpenCheck(await readHeader(exec, id, true), data.rowVersion);
    pickActions(await readActions(exec, id), data.actionIds);
    await exec()
      .input('id', sql.NVarChar(100), id)
      .query('UPDATE fc_preopen_checks SET updated_at = GETDATE() WHERE id = @id');
  }, 'workshop-claim');
}

async function writeStamp(exec: Exec, checkId: string, ids: readonly string[], jobId: string): Promise<void> {
  const request = exec().input('check_id', sql.NVarChar(100), checkId).input('job', sql.NVarChar(100), jobId);
  ids.forEach((actionId, i) => request.input(`a${i}`, sql.NVarChar(100), actionId));
  await request.query(`
    UPDATE fc_preopen_actions
    SET workshop_job_id = @job, status = CASE WHEN status = 'OPEN' THEN 'IN_PROGRESS' ELSE status END, updated_at = GETDATE()
    WHERE check_id = @check_id AND workshop_job_id IS NULL AND id IN (${ids.map((_, i) => `@a${i}`).join(', ')})`);
}

/** Record the job on the actions + WORKSHOP event (no version check). Best-effort: logged, never thrown. */
async function stamp(header: PreopenCheckHeader, ids: readonly string[], jobId: string, note: string, actor: WorkshopActor): Promise<boolean> {
  try {
    await inPreopenTransaction(async (exec) => {
      const locked = await readHeader(exec, header.id, true);
      if (!locked) throw new PreopenError('NOT_FOUND', 'Pre-open check not found');
      const actions = await readActions(exec, header.id);
      await writeStamp(exec, header.id, ids, jobId);
      const stamped = new Set(ids);
      const next = statusAfterActions(locked.status, actions.map((a) => ({
        status: stamped.has(a.id) && a.workshopJobId === null && a.status === 'OPEN' ? 'IN_PROGRESS' : a.status,
      })));
      await exec()
        .input('id', sql.NVarChar(100), header.id)
        .input('status', sql.VarChar(16), next)
        .query('UPDATE fc_preopen_checks SET status = @status, updated_at = GETDATE() WHERE id = @id');
      const at = { checkId: header.id, plate: locked.vehicleNumber };
      await recordPreopenEvent(exec, { ...at, kind: 'WORKSHOP', to: jobId, note }, actor);
      if (next !== locked.status) await recordPreopenEvent(exec, { ...at, kind: 'STATUS', from: locked.status, to: next }, actor);
    }, 'workshop-stamp');
    return true;
  } catch (error) {
    console.error(`[preopen] workshop job ${jobId} was opened but could not be stored on check ${header.ref}:`, error);
    return false;
  }
}

// ---------------------------------------------------------------- act

async function openJob(header: PreopenCheckHeader, data: WorkshopSendInput, picked: PreopenActionRow[], user: WorkshopActor): Promise<string> {
  const result = await checkInWorkshopJob(user, {
    vehicleNumber: header.vehicleNumber, workshopName: data.workshopName, repairType: repairTypeFor(picked),
    notes: workshopNotes(header.ref, picked),
  });
  if (result.kind === 'VEHICLE_NOT_FOUND') throw new PreopenError('NOT_FOUND', `Vehicle ${header.vehicleNumber} not found`);
  if (result.kind === 'ACTIVE') throw activeError(header.vehicleNumber, result.active);
  return result.job.id;
}

/** A WORKSHOP_ACTIVE raised after the claim, with the check's fresh rowVersion added (best-effort). */
async function withFreshVersion(pool: Pool, id: string, error: PreopenError): Promise<PreopenError> {
  try {
    const fresh = await readHeader(() => pool.request(), id);
    if (!fresh) return error;
    return new PreopenError(error.code, error.message, error.issues, { ...error.extra, rowVersion: fresh.rowVersion });
  } catch (readError) {
    console.error(`[preopen] could not re-read check ${id} after a raced workshop job:`, readError);
    return error;
  }
}

/** openJob, but a raced ACTIVE answer carries the post-claim version for "Link to job". */
async function openJobAfterClaim(pool: Pool, header: PreopenCheckHeader, data: WorkshopSendInput, picked: PreopenActionRow[], user: WorkshopActor): Promise<string> {
  try {
    return await openJob(header, data, picked, user);
  } catch (error) {
    if (error instanceof PreopenError && error.code === 'WORKSHOP_ACTIVE') throw await withFreshVersion(pool, header.id, error);
    throw error;
  }
}

async function releaseVendor(workshopJobId: string, vendorId: string | undefined, user: WorkshopActor, ref: string): Promise<VendorOutcome> {
  if (!vendorId) return null;
  try {
    const result = await assignVendor({ workshopJobId, vendorId, actorUserId: user.userId });
    logActionAudit(user, {
      action: 'UPDATE', module: 'workshop', recordTable: 'workshop_jobs', recordId: workshopJobId,
      fieldName: 'vendor_id', newValue: vendorId, summary: `Assigned workshop job to vendor ${vendorId} (${ref})`,
    }).catch((e) => console.error('[preopen] vendor assign audit failed:', e));
    return { ok: true, result };
  } catch (error) {
    // The job stands; the CCE can pick the vendor from Workshop → Vendor not set.
    if (error instanceof ReleaseError) return { ok: false, error: error.message };
    console.error('[preopen] vendor assign failed:', error);
    return { ok: false, error: 'Could not send the job to the vendor — assign it from Workshop' };
  }
}

/** Precheck: header, version, status and selection; then the active job (link target or WORKSHOP_ACTIVE). */
async function precheck(pool: Pool, id: string, data: WorkshopSendInput): Promise<{ header: PreopenCheckHeader; picked: PreopenActionRow[] }> {
  if (!(await hasPreopenQcSchema(pool))) throw new PreopenError('NOT_READY', 'Pre-open QC is not set up on this database yet');
  const header = assertOpenCheck(await readHeader(() => pool.request(), id), data.rowVersion);
  const picked = pickActions(await readActions(() => pool.request(), id), data.actionIds);
  const active = await findActiveJob(pool, header.vehicleNumber);
  if (data.linkJobId !== undefined) {
    if (active?.id !== data.linkJobId) throw new PreopenError('BAD_STATUS', `That job is not the active workshop job for ${header.vehicleNumber}`);
  } else if (active) {
    throw activeError(header.vehicleNumber, active);
  }
  return { header, picked };
}

/** Send 1–20 OPEN / IN_PROGRESS actions to a new workshop job (or link them to the vehicle's active one). */
export async function sendToWorkshop(pool: Pool, id: string, input: WorkshopSendInput, user: WorkshopActor): Promise<WorkshopSent> {
  const data = parse(workshopSendSchema, input);
  const { header, picked } = await precheck(pool, id, data);
  await claim(id, data);
  const labels = picked.map((a) => a.label).join('; ');
  const linking = data.linkJobId !== undefined;
  const workshopJobId = linking ? (data.linkJobId as string) : await openJobAfterClaim(pool, header, data, picked, user);
  const note = linking
    ? `Linked to active job: ${labels}`
    : `${repairTypeFor(picked)} at ${data.workshopName}: ${labels}`;
  await stamp(header, picked.map((a) => a.id), workshopJobId, note, user);
  const vendor = linking ? null : await releaseVendor(workshopJobId, data.vendorId, user, header.ref);
  return { check: await getCheckDetail(pool, id), workshopJobId, vendor };
}
