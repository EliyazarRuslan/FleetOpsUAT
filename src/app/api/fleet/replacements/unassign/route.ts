import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { releasePreviousCover } from '@/server/replacements/chain';
import { findRentalLaneJobsByCover, recordRentalStateFlip } from '@/server/detailing/rentalState';

/**
 * POST /api/fleet/replacements/unassign
 *
 * Remove a wrongly-assigned replacement vehicle — the Command Center inverse
 * of the assign flow. Works for covers assigned from either source (pool or
 * availability register):
 *
 *   1. releasePreviousCover(): clears fc_replacement_pool.replacement_for,
 *      sets the pool status, closes fc_replacement_events rows, and syncs the
 *      fc_vehicle_availability mirror back off 'Replacement'.
 *   2. Clears replacement fields on any fc_detailing_jobs row referencing the
 *      cover, and resets replacement_decision so the job returns to the
 *      undecided Assign / Not Needed state.
 *   3. Canonical vehicle_statuses gets the matching code via
 *      changeVehicleStatus() — best-effort, never fails the unassign.
 */

const STATUS_TO_CANONICAL: Record<string, string> = {
  Available: 'AVAILABLE',
  Workshop: 'WORKSHOP',
};

const bodySchema = z.object({
  vehicle: z.string().trim().min(1).max(20),
  /** Status the released vehicle goes back to. Wrong assignments default to Available. */
  releasedStatus: z.enum(['Available', 'Workshop', 'Pending QC']).default('Available'),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'vehicle-availability', 'unassign-replacement', {
      legacyRoles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce', 'traffic_controller'],
    });

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid body' }, { status: 400 });
    }
    const vehicle = parsed.data.vehicle.toUpperCase();
    const { releasedStatus } = parsed.data;

    const pool = await getPool();

    // Guard: only unassign a vehicle that is actually covering something —
    // an open chain event, a pool row pointing at a root, or a detailing job.
    const activeResult = await pool.request()
      .input('veh', sql.NVarChar(20), vehicle)
      .query(`
        SELECT
          (SELECT COUNT(*) FROM fc_replacement_events WHERE covering_vehicle = @veh AND released_at IS NULL) AS openEvents,
          (SELECT COUNT(*) FROM fc_replacement_pool WHERE UPPER(vehicle) = @veh AND replacement_for IS NOT NULL AND replacement_for <> '') AS poolAssignments,
          (SELECT COUNT(*) FROM fc_detailing_jobs WHERE UPPER(replacement_vehicle) = @veh) AS detailingRefs
      `);
    const active = activeResult.recordset[0] as { openEvents: number; poolAssignments: number; detailingRefs: number };
    if (!active.openEvents && !active.poolAssignments && !active.detailingRefs) {
      return NextResponse.json(
        { success: false, error: `${vehicle} is not an active replacement` },
        { status: 404 },
      );
    }

    // Pool row + chain events + availability mirror. Never throws.
    await releasePreviousCover(pool, vehicle, {
      releasedBy: user.email,
      releasedStatus,
    });

    // Rental lane jobs this cover is on, captured BEFORE the clear below —
    // afterwards there is no plate left to match them by.
    const rentalLaneJobIds = await findRentalLaneJobsByCover(pool, vehicle);

    // Command Center: clear the replacement fields and reset the decision so
    // the job shows Assign / Not Needed again.
    await pool.request()
      .input('veh', sql.NVarChar(50), vehicle)
      .query(`
        UPDATE fc_detailing_jobs
        SET replacement_vehicle = NULL,
            replacement_vehicle_model = NULL,
            rpl_veh_location = NULL,
            replacement_decision = NULL,
            updated_at = GETDATE()
        WHERE UPPER(replacement_vehicle) = @veh
      `);

    // Close Rental → Open Rental. Deliberately independent of the
    // replacement_decision reset above: clearing the plate leaves the job
    // UNDECIDED rather than re-blocked, and the rental state is not the
    // decision field. History line only — the state itself is derived.
    await recordRentalStateFlip({
      jobIds: rentalLaneJobIds,
      to: 'OPEN_RENTAL',
      plate: vehicle,
      actorUserId: user.userId,
      actorEmail: user.email,
    });

    // Audit log — best-effort, non-blocking.
    logPatchAudit(
      user,
      'replacements',
      'fc_replacement_pool',
      vehicle,
      { replacementFor: '', status: releasedStatus },
      { replacementFor: 'replacement_for', status: 'status' },
    ).catch((e) => console.error('[replacements unassign] audit failed:', e));

    // DATA CONSISTENCY: mirror to canonical vehicle_statuses — best-effort,
    // an unmapped status or missing vehicles row must never fail the unassign.
    const canonicalCode = STATUS_TO_CANONICAL[releasedStatus];
    if (canonicalCode) {
      try {
        const vehicleRow = await db.vehicle.findUnique({
          where: { vehicleNumber: vehicle },
          select: { id: true },
        });
        if (vehicleRow) {
          await changeVehicleStatus({
            vehicleId: vehicleRow.id,
            newCode: canonicalCode,
            source: 'REPLACEMENT_POOL',
            actorUserId: user.userId,
          });
        } else {
          console.error(`[replacements unassign] No vehicles row for "${vehicle}" — skipped canonical sync`);
        }
      } catch (statusSyncErr) {
        console.error('[replacements unassign] canonical sync failed:', statusSyncErr);
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[replacements unassign] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to remove replacement' }, { status: 500 });
  }
}
