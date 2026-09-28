import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { getOpenCoversOf, releaseCoverForRoot } from '@/server/replacements/chain';

/**
 * POST /api/fleet/replacements/release-root
 *
 * Release ONE contract vehicle from a cover that may be holding several
 * (VEH12 covers Veh 1 + Veh 2; Veh 1 is back). Other roots stay open and the
 * cover stays out. When the last root closes this is the full release —
 * identical end state to /unassign, including the canonical status cascade.
 */

const STATUS_TO_CANONICAL: Record<string, string> = {
  Available: 'AVAILABLE',
  Workshop: 'WORKSHOP',
};

const bodySchema = z.object({
  vehicle: z.string().trim().min(1).max(20),
  root: z.string().trim().min(1).max(20),
  /** Status the cover returns to once its LAST root is released. */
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
    const root = parsed.data.root.toUpperCase();
    const { releasedStatus } = parsed.data;

    const pool = await getPool();
    const open = await getOpenCoversOf(pool, vehicle);
    if (!open.some((o) => o.rootVehicle === root)) {
      return NextResponse.json({ success: false, error: `${vehicle} is not covering ${root}` }, { status: 404 });
    }

    const { remainingRoots } = await releaseCoverForRoot(pool, vehicle, root, {
      releasedBy: user.email,
      releasedStatus,
    });
    const fullyReleased = remainingRoots.length === 0;

    // Command Center: only the released root's job goes back to undecided.
    await pool.request()
      .input('veh', sql.NVarChar(50), vehicle)
      .input('root', sql.NVarChar(50), root)
      .query(`
        UPDATE fc_detailing_jobs
        SET replacement_vehicle = NULL,
            replacement_vehicle_model = NULL,
            rpl_veh_location = NULL,
            replacement_decision = NULL,
            updated_at = GETDATE()
        WHERE UPPER(replacement_vehicle) = @veh AND UPPER(vehicle_number) = @root
      `);

    // Audit log — best-effort, non-blocking.
    logPatchAudit(
      user,
      'replacements',
      'fc_replacement_pool',
      vehicle,
      { replacementFor: remainingRoots[0] ?? '', status: fullyReleased ? releasedStatus : '' },
      { replacementFor: 'replacement_for', status: 'status' },
    ).catch((e) => console.error('[replacements release-root] audit failed:', e));

    // DATA CONSISTENCY: on the last root, mirror to canonical vehicle_statuses
    // exactly like /unassign — best-effort, never fails the release.
    if (fullyReleased) {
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
            console.error(`[replacements release-root] No vehicles row for "${vehicle}" — skipped canonical sync`);
          }
        } catch (statusSyncErr) {
          console.error('[replacements release-root] canonical sync failed:', statusSyncErr);
        }
      }
    }

    return NextResponse.json({ success: true, data: { remainingRoots, fullyReleased } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[replacements release-root] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to release cover' }, { status: 500 });
  }
}
