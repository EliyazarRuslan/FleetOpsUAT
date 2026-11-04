// Confirm the availability-register suggestion for a pre-open check (spec
// 2026-11-02 §5–§6, plan Task 3.7), copied from damage billing's
// confirmVehicleStatus (vehicleFollowUp.ts):
//   1. precheck outside any transaction: schema, header, row version, a live
//      check (one with a suggestion: not CONSUMED / LAPSED), the caller's
//      field permission on `status`, the plate on the register;
//   2. CLAIM: the check row WITH (UPDLOCK, HOLDLOCK), version and status
//      re-checked, then row_version bumped — a racing second click loses here;
//   3. act with NO pre-open lock held: patchVehicleAvailability (the same
//      logic, permission and audit as PATCH /api/vehicle-availability);
//   4. STAMP (best-effort, logged): confirmed_status + the VEHICLE_STATUS event
//      in one transaction, no version check, so the register change is never
//      lost to a later edit.
// Availability register only: "Pending QC" has no valid canonical path from
// AVAILABLE (src/server/status/transitions.ts), so changeVehicleStatus is never
// called here (HARD RULE 5, open question 10).
import { AuthError } from '@/lib/auth';
import { sql } from '@/lib/db';
import { suggestedPreopenStatus, vehicleStatusSchema, type VehicleStatusInput } from '@/lib/preopen/vehicleStatus';
import { deniedAvailabilityFields, findAvailabilityRowId, patchVehicleAvailability } from '@/server/vehicleAvailability/patchRow';
import type { AuthUser } from '@/types/auth';
import { parse } from './actions';
import { getCheckDetail, type PreopenCheckDetail } from './detail';
import { conflict, PreopenError } from './errors';
import { recordPreopenEvent } from './events';
import { readHeader, sameVersion, type PreopenCheckHeader } from './rows';
import { hasPreopenQcSchema } from './schema';
import { inPreopenTransaction } from './txn';

type Pool = { request: () => sql.Request };

/** A live check (one the register suggestion applies to) at the version the client saw. */
function assertLiveCheck(header: PreopenCheckHeader | null, rowVersion: string): PreopenCheckHeader {
  if (!header) throw new PreopenError('NOT_FOUND', 'Pre-open check not found');
  if (!sameVersion(header.rowVersion, rowVersion)) throw conflict();
  if (suggestedPreopenStatus(header.status) === null) {
    throw new PreopenError('BAD_STATUS', `A ${header.status} check no longer sets the vehicle status`);
  }
  return header;
}

/** Under the check lock: version and status re-checked, then row_version bumped. */
async function claim(id: string, rowVersion: string): Promise<void> {
  await inPreopenTransaction(async (exec) => {
    assertLiveCheck(await readHeader(exec, id, true), rowVersion);
    await exec()
      .input('id', sql.NVarChar(100), id)
      .query('UPDATE fc_preopen_checks SET updated_at = GETDATE() WHERE id = @id');
  }, 'vehicle-status-claim');
}

/** Record the confirmed status + VEHICLE_STATUS event (no version check). Best-effort: logged, never thrown. */
async function stamp(header: PreopenCheckHeader, status: string, user: AuthUser): Promise<boolean> {
  try {
    await inPreopenTransaction(async (exec) => {
      const locked = await readHeader(exec, header.id, true);
      if (!locked) throw new PreopenError('NOT_FOUND', 'Pre-open check not found');
      await exec()
        .input('id', sql.NVarChar(100), header.id)
        .input('status', sql.NVarChar(40), status)
        .query('UPDATE fc_preopen_checks SET confirmed_status = @status, updated_at = GETDATE() WHERE id = @id');
      await recordPreopenEvent(exec, {
        checkId: header.id, plate: locked.vehicleNumber, kind: 'VEHICLE_STATUS', from: locked.confirmedStatus, to: status,
      }, { userId: user.userId });
    }, 'vehicle-status-stamp');
    return true;
  } catch (error) {
    console.error(`[preopen] vehicle status ${status} was set on the register but could not be stored on check ${header.ref}:`, error);
    return false;
  }
}

/** Precheck: schema, header, version, live status, field permission, register row. */
async function precheck(pool: Pool, id: string, data: VehicleStatusInput, user: AuthUser): Promise<{ header: PreopenCheckHeader; rowId: number }> {
  if (!(await hasPreopenQcSchema(pool))) throw new PreopenError('NOT_READY', 'Pre-open QC is not set up on this database yet');
  const header = assertLiveCheck(await readHeader(() => pool.request(), id), data.rowVersion);
  if ((await deniedAvailabilityFields(user, { status: data.status })).length > 0) {
    throw new AuthError('No permission to edit: status', 403);
  }
  const rowId = await findAvailabilityRowId(header.vehicleNumber);
  if (rowId === null) {
    throw new PreopenError('NOT_ON_REGISTER', `${header.vehicleNumber} is not on the vehicle availability register`);
  }
  return { header, rowId };
}

/** Set fc_vehicle_availability.status for the check's plate (Pending QC / Available) and remember it. */
export async function confirmPreopenVehicleStatus(
  pool: Pool, id: string, input: VehicleStatusInput, user: AuthUser,
): Promise<PreopenCheckDetail> {
  const data = parse(vehicleStatusSchema, input);
  const { header, rowId } = await precheck(pool, id, data, user);
  await claim(id, data.rowVersion);
  const result = await patchVehicleAvailability(user, rowId, { status: data.status });
  if (!result.ok) {
    if (result.status === 403) throw new AuthError(result.error, 403);
    throw new PreopenError(result.status === 404 ? 'NOT_ON_REGISTER' : 'INVALID', result.error);
  }
  await stamp(header, data.status, user);
  return getCheckDetail(pool, id);
}
