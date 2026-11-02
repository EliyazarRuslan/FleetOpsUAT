// After the settlement (spec 2026-10-26 §7 Vehicle status card, §9): confirm
// the suggested availability status through the SAME server logic as
// PATCH /api/vehicle-availability (its field permission included), and start a
// BODY_WORK workshop job through the same logic as POST /api/workshop, with an
// optional vendor to open the vendor-portal quote. Both CLAIM the client's
// row_version under the row lock first (bumping it, so a racing second click
// loses before acting), then act, then store what they did on the assessment
// (confirmed_status / workshop_job_id) — a conflict never orphans a job, and a
// created job's id is recorded even if the row moved on meanwhile (M5 #9).
import { sql } from '@/lib/db';
import type { VehicleStatusInput, WorkshopStartInput } from '@/lib/damageBilling/assessmentSchemas';
import { AuthError } from '@/lib/auth';
import { logActionAudit } from '@/server/audit';
import { deniedAvailabilityFields, findAvailabilityRowId, patchVehicleAvailability } from '@/server/vehicleAvailability/patchRow';
import { assignVendor, ReleaseError, type ReleaseResult } from '@/server/vendorPortal/release';
import { checkInWorkshopJob } from '@/server/workshop/checkIn';
import type { AuthUser } from '@/types/auth';
import { getAssessment, MODULE, TABLE, type AssessmentView, type Pool } from './assessments';
import { readHeader, type AssessmentHeader } from './assessmentRows';
import { conflict, DamageBillingError } from './errors';
import { currentHeader, sameVersion } from './settle';
import { inDamageTransaction } from './txn';

/**
 * Claim the version the client saw: under the row lock check it (and `guard`),
 * then bump row_version so a racing second request fails here, before acting.
 */
async function claim(pool: Pool, id: string, rowVersion: string, label: string, guard?: (h: AssessmentHeader) => void): Promise<void> {
  await inDamageTransaction(pool, async (exec) => {
    const locked = await readHeader(exec, id, true);
    if (!locked || !sameVersion(locked.rowVersion, rowVersion)) throw conflict();
    guard?.(locked);
    await exec()
      .input('id', sql.NVarChar(100), id)
      .query(`UPDATE fc_damage_assessments SET updated_at = GETDATE()
        OUTPUT CONVERT(VARCHAR(18), inserted.row_version, 1) AS row_version
        WHERE id = @id`);
  }, `${label}-claim`);
}

/** Record what was done (after the claim — no version check, so it is never lost to a later edit). */
async function stamp(pool: Pool, id: string, column: 'confirmed_status' | 'workshop_job_id', value: string): Promise<boolean> {
  try {
    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('value', sql.NVarChar(100), value)
      .query(`UPDATE fc_damage_assessments SET ${column} = @value, updated_at = GETDATE() WHERE id = @id`);
    return true;
  } catch (error) {
    console.error(`[damage-billing] ${column} = ${value} was done but could not be stored on assessment ${id}:`, error);
    return false;
  }
}

/** Set fc_vehicle_availability.status for the plate (field permission enforced) and remember it. */
export async function confirmVehicleStatus(pool: Pool, id: string, input: VehicleStatusInput, user: AuthUser): Promise<AssessmentView> {
  const header = await currentHeader(pool, id, input.rowVersion);
  if ((await deniedAvailabilityFields(user, { status: input.status })).length > 0) {
    throw new AuthError('No permission to edit: status', 403);
  }
  const rowId = await findAvailabilityRowId(header.vehicleNumber);
  if (rowId === null) throw new DamageBillingError('NOT_ON_REGISTER', `${header.vehicleNumber} is not on the vehicle availability register`);
  await claim(pool, id, input.rowVersion, 'vehicle-status');
  const result = await patchVehicleAvailability(user, rowId, { status: input.status });
  if (!result.ok) {
    if (result.status === 403) throw new AuthError(result.error, 403);
    throw new DamageBillingError(result.status === 404 ? 'NOT_ON_REGISTER' : 'INVALID', result.error);
  }
  await stamp(pool, id, 'confirmed_status', input.status);
  await logActionAudit(user, {
    action: 'UPDATE', module: MODULE, recordTable: TABLE, recordId: id, fieldName: 'confirmed_status',
    oldValue: header.confirmedStatus ?? '', newValue: input.status,
    summary: `${header.ref}: confirmed vehicle status ${input.status} for ${header.vehicleNumber}`,
  });
  return getAssessment(pool, id);
}

export type VendorOutcome = { ok: true; result: ReleaseResult } | { ok: false; error: string } | null;

export interface WorkshopStarted { assessment: AssessmentView; workshopJobId: string; vendor: VendorOutcome }

async function releaseVendor(workshopJobId: string, vendorId: string | undefined, actorUserId: number): Promise<VendorOutcome> {
  if (!vendorId) return null;
  try {
    return { ok: true, result: await assignVendor({ workshopJobId, vendorId, actorUserId }) };
  } catch (error) {
    // The job stands; the CCE can pick the vendor from Workshop → Vendor not set.
    if (error instanceof ReleaseError) return { ok: false, error: error.message };
    console.error('[damage-billing] vendor assign failed:', error);
    return { ok: false, error: 'Could not send the job to the vendor — assign it from Workshop' };
  }
}

/**
 * Open a BODY_WORK job for the vehicle (one active job per vehicle: an active
 * one → 409 WORKSHOP_ACTIVE with its id), store workshop_job_id, then release
 * it to the vendor when one was picked. Callers check workshop permissions.
 */
export async function startWorkshopJob(pool: Pool, id: string, input: WorkshopStartInput, user: AuthUser): Promise<WorkshopStarted> {
  const header = await currentHeader(pool, id, input.rowVersion);
  const alreadyStarted = (h: AssessmentHeader) => {
    if (h.workshopJobId) {
      throw new DamageBillingError('WORKSHOP_ACTIVE', 'A workshop job was already started from this assessment', undefined, { workshopJobId: h.workshopJobId });
    }
  };
  alreadyStarted(header);
  await claim(pool, id, input.rowVersion, 'workshop', alreadyStarted);
  const result = await checkInWorkshopJob(user, {
    vehicleNumber: header.vehicleNumber, workshopName: input.workshopName, repairType: 'BODY_WORK',
    notes: `Damage settlement ${header.ref}`,
  });
  if (result.kind === 'VEHICLE_NOT_FOUND') throw new DamageBillingError('NOT_FOUND', `Vehicle ${header.vehicleNumber} not found`);
  if (result.kind === 'ACTIVE') {
    throw new DamageBillingError(
      'WORKSHOP_ACTIVE',
      `${header.vehicleNumber} already has an active job at ${result.active.workshopName} (status: ${result.active.status})`,
      undefined, { workshopJobId: result.active.id },
    );
  }
  const workshopJobId = result.job.id;
  // Even when this cannot be stored the job stands: the id is audited and returned (one active job per vehicle).
  await stamp(pool, id, 'workshop_job_id', workshopJobId);
  await logActionAudit(user, {
    action: 'UPDATE', module: MODULE, recordTable: TABLE, recordId: id, fieldName: 'workshop_job_id', newValue: workshopJobId,
    summary: `${header.ref}: started BODY_WORK job ${workshopJobId} at ${input.workshopName}`,
  });
  const vendor = await releaseVendor(workshopJobId, input.vendorId, user.userId);
  if (vendor?.ok && input.vendorId) {
    await logActionAudit(user, {
      action: 'UPDATE', module: 'workshop', recordTable: 'workshop_jobs', recordId: workshopJobId,
      fieldName: 'vendor_id', newValue: input.vendorId, summary: `Assigned workshop job to vendor ${input.vendorId} (${header.ref})`,
    });
  }
  return { assessment: await getAssessment(pool, id), workshopJobId, vendor };
}
