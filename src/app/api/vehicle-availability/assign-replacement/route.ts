import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import { logPatchAudit } from '@/server/audit';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import {
  resolveRoot,
  getOpenCoversOf,
  closeCoverEvents,
  reconcileCoverRow,
  getActiveCover,
  releasePreviousCover,
  releaseOtherCovers,
  recordAssignment,
} from '@/server/replacements/chain';
import {
  encodeReplacementReason,
  replacementReasonCodeSchema,
  replacementReasonNoteSchema,
} from '@/lib/replacementReasons';
import { findRentalLaneJobsByCover, recordRentalStateFlip } from '@/server/detailing/rentalState';
import { guardBooking, holdResponseExtra, recordBookingOverride } from '@/server/accidents/bookingHold';

/**
 * POST /api/vehicle-availability/assign-replacement
 *
 * Assign a vehicle from the Vehicle Availability register as the replacement
 * for a fleet vehicle. Mirrors the Replacement Pool assign flow
 * (PATCH /api/fleet/replacements with replacementFor):
 *
 *   1. fc_vehicle_availability row → status 'Reserved For Replacement',
 *      replacement_info, customer (from the target's fleet listing),
 *      date_out = today. Flips to 'Replacement' on mobile Drive Out.
 *   2. Most recent fc_detailing_jobs row for the target vehicle gets
 *      replacement_vehicle / model / location, decision reset.
 *   3. Matching fc_replacement_pool row (same plate), if any, is kept in
 *      sync so both registers agree.
 *   4. Canonical vehicle_statuses gets RESERVED via changeVehicleStatus()
 *      — best-effort, never fails the assign (REPLACEMENT_OUT lands on
 *      mobile Drive Out).
 */

const bodySchema = z
  .object({
    id: z.number().int().positive(),
    replacementFor: z.string().trim().min(1).max(20),
    /** Exact fc_detailing_jobs id the CCE assigned from — pins the Command
     *  Center sync to that job instead of the most-recent-by-date guess. */
    detailingJobId: z.string().trim().min(1).max(100).optional(),
    /** Why this hop happened, and the breakdown case that caused it. */
    reasonCode: replacementReasonCodeSchema.optional(),
    reasonNote: replacementReasonNoteSchema.optional(),
    breakdownCaseId: z.string().trim().min(1).max(100).optional(),
    /** Deprecated free-text reason — honoured only when reasonCode is absent. */
    swapReason: z.string().trim().max(200).optional(),
    /** Status the released previous cover moves to. */
    releasedStatus: z.string().trim().max(50).optional(),
    /** When this vehicle already covers other roots: keep them (extend, default) or drop them (swap). */
    coverMode: z.enum(['swap', 'extend']).optional(),
  })
  .refine((v) => v.reasonCode !== 'OTHER' || Boolean(v.reasonNote), {
    message: 'Describe the reason when choosing Other',
    path: ['reasonNote'],
  });

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'vehicle-availability', 'assign-replacement', {
      legacyRoles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce', 'traffic_controller'],
    });

    const rawBody: unknown = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid body' }, { status: 400 });
    }
    const { id, detailingJobId, reasonCode, reasonNote, breakdownCaseId, swapReason, releasedStatus, coverMode } = parsed.data;
    // Structured reason wins; the free-text field stays honoured for callers
    // that predate the vocabulary.
    const chainReason = encodeReplacementReason(reasonCode, reasonNote) ?? swapReason?.trim() ?? null;
    const requestedFor = parsed.data.replacementFor.toUpperCase();

    const pool = await getPool();

    const rowResult = await pool.request()
      .input('id', sql.Int, id)
      .query(`
        SELECT va.vehicle_no, va.status,
               COALESCE(fl.model, va.make_model) AS make_model,
               COALESCE(va.car_park_location, va.location) AS location
        FROM fc_vehicle_availability va
        LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = va.vehicle_no
        WHERE va.id = @id
      `);
    const row = rowResult.recordset[0] as
      | { vehicle_no: string | null; status: string | null; make_model: string | null; location: string | null }
      | undefined;
    if (!row) return NextResponse.json({ success: false, error: 'Row not found' }, { status: 404 });
    if (!row.vehicle_no) {
      return NextResponse.json({ success: false, error: 'Availability row has no vehicle number' }, { status: 400 });
    }
    const vehicleNo = String(row.vehicle_no).trim().toUpperCase();

    // Accident booking guard (flag-gated): the availability vehicle is going out on cover.
    const holdGuard = await guardBooking(user, [vehicleNo], (rawBody as { accidentHoldOverride?: unknown }).accidentHoldOverride);
    if (!holdGuard.ok) return holdGuard.response;

    // Resolve the ROOT contract vehicle (the target may itself be a covering
    // vehicle). A cover already out for other roots EXTENDS by default (VEH12
    // covers Veh 1 and now Veh 2 too) or SWAPS (drops them); either way the
    // root invariant — one active cover per root — is enforced below.
    const resolution = await resolveRoot(pool, requestedFor);
    if (resolution.kind === 'ambiguous') {
      return NextResponse.json(
        { success: false, error: `${requestedFor} covers ${resolution.roots.join(', ')} — pick which one` },
        { status: 400 },
      );
    }
    const replacementFor = resolution.root;
    if (replacementFor === vehicleNo) {
      return NextResponse.json({ success: false, error: `${vehicleNo} cannot cover itself` }, { status: 400 });
    }
    const selfOpen = await getOpenCoversOf(pool, vehicleNo);
    if (selfOpen.some((o) => o.rootVehicle === replacementFor)) {
      return NextResponse.json({ success: false, error: `${vehicleNo} already covers ${replacementFor}` }, { status: 409 });
    }
    const otherRoots = selfOpen.map((o) => o.rootVehicle);
    const mode: 'swap' | 'extend' | 'none' = otherRoots.length > 0 ? (coverMode ?? 'extend') : 'none';
    const overrideAuditFailed = await recordBookingOverride(holdGuard, user, { where: 'Replacement assign (availability)', ref: `cover for ${replacementFor}` });
    if (overrideAuditFailed) return overrideAuditFailed;
    if (mode === 'swap') {
      await closeCoverEvents(pool, vehicleNo, otherRoots, user.email, releasedStatus ?? null);
    }
    const prevCover = await getActiveCover(pool, replacementFor);

    // Customer of the vehicle being replaced — fleet listing is the master.
    const custResult = await pool.request()
      .input('veh', sql.NVarChar(20), replacementFor)
      .query('SELECT customer_name FROM fc_fleet_listing WHERE vehicle_no = @veh');
    const customer: string | null = custResult.recordset[0]?.customer_name ?? null;

    const today = todaySg();
    const replacementInfo = `Replacement for ${replacementFor}`;

    // Extend: the row is already out on cover — leave status/date_out alone;
    // replacement_info is re-derived from the open events after the hop.
    if (mode !== 'extend') {
    await pool.request()
      .input('id', sql.Int, id)
      .input('info', sql.NVarChar(255), replacementInfo)
      .input('cust', sql.NVarChar(255), customer)
      .input('out', sql.NVarChar(20), today)
      .query(`
        UPDATE fc_vehicle_availability
        SET status = 'Reserved For Replacement',
            replacement_info = @info,
            customer = @cust,
            date_out = @out,
            updated_at = GETDATE()
        WHERE id = @id
      `);

    // Audit log — best-effort, non-blocking.
    logPatchAudit(
      user,
      'vehicle-availability',
      'fc_vehicle_availability',
      String(id),
      { status: 'Reserved For Replacement', replacementInfo, customer: customer ?? '', dateOut: today },
      { status: 'status', replacementInfo: 'replacement_info', customer: 'customer', dateOut: 'date_out' },
    ).catch((e) => console.error('[availability assign] audit failed:', e));
    }

    // Replacement chain: release the previous cover (if this is a swap) and
    // record the hop. Best-effort — never fails the assign.
    try {
      const replaced =
        prevCover && prevCover.coveringVehicle.toUpperCase() !== vehicleNo ? prevCover.coveringVehicle : null;
      if (replaced) {
        await releasePreviousCover(pool, replaced, {
          releasedBy: user.email,
          releasedStatus: releasedStatus ?? null,
        });
      }
      await recordAssignment(pool, {
        rootVehicle: replacementFor,
        coveringVehicle: vehicleNo,
        replacedVehicle: replaced,
        reason: chainReason,
        source: 'AVAILABILITY',
        breakdownCaseId: breakdownCaseId ?? null,
        assignedBy: user.email,
      });
      // One active cover per root — sweep stragglers that bypassed the events table.
      await releaseOtherCovers(pool, replacementFor, vehicleNo, user.email, releasedStatus ?? null);
      // Multi-root cover: primary root + replacement_info come from the open events.
      if (mode !== 'none') await reconcileCoverRow(pool, vehicleNo);
    } catch (chainErr) {
      console.error('[availability assign] chain event failed:', chainErr);
    }

    // Sync the detailing job — the exact job the CCE assigned from when
    // detailingJobId was sent, else most recent for the vehicle (same shape
    // as the Replacement Pool sync in /api/fleet/replacements PATCH).
    try {
      const result = await pool.request()
        .input('veh', sql.NVarChar(20), replacementFor)
        .input('rv', sql.NVarChar(50), vehicleNo)
        .input('rm', sql.NVarChar(255), row.make_model)
        .input('rl', sql.NVarChar(100), row.location)
        .input('jobId', sql.VarChar(100), detailingJobId ?? null)
        .query(`
          UPDATE fc_detailing_jobs
          SET replacement_vehicle = @rv,
              replacement_vehicle_model = @rm,
              rpl_veh_location = @rl,
              replacement_decision = NULL,
              updated_at = GETDATE()
          WHERE id = COALESCE(@jobId, (
            SELECT TOP 1 id FROM fc_detailing_jobs
            WHERE vehicle_number = @veh
            ORDER BY job_date DESC, created_at DESC
          ))
        `);
      if (result.rowsAffected[0] === 0) {
        console.log(`[availability assign] No detailing job found for ${replacementFor}`);
      }
      // Open Rental → Close Rental: an Open Rental job that now carries this
      // plate moves lanes (@/server/detailing/rentalState). Safekeeping and
      // non-rental lanes are untouched.
      await recordRentalStateFlip({
        jobIds: await findRentalLaneJobsByCover(pool, vehicleNo),
        to: 'CLOSE_RENTAL',
        plate: vehicleNo,
        actorUserId: user.userId,
        actorEmail: user.email,
      });
    } catch (syncErr) {
      console.error('[availability assign] detailing sync failed:', syncErr);
    }

    // Keep a matching Replacement Pool row (same plate) consistent — update
    // only, never insert; the pool remains its own curated register. The
    // replacement_for audit row is what powers Replacement History's
    // "assigned by", so log it whenever a pool row was synced.
    if (mode !== 'extend') try {
      const poolRowResult = await pool.request()
        .input('rv0', sql.NVarChar(50), vehicleNo)
        .query('SELECT id FROM fc_replacement_pool WHERE vehicle = @rv0');
      const poolRowId: string | undefined = poolRowResult.recordset[0]?.id;
      if (poolRowId) {
        await pool.request()
          .input('rid', sql.NVarChar(100), poolRowId)
          .input('rf', sql.NVarChar(20), replacementFor)
          .query(`
            UPDATE fc_replacement_pool
            SET status = 'Reserved For Replacement', replacement_for = @rf, updated_at = GETDATE()
            WHERE id = @rid
          `);
        logPatchAudit(
          user,
          'replacements',
          'fc_replacement_pool',
          poolRowId,
          { replacementFor, status: 'Reserved For Replacement' },
          { replacementFor: 'replacement_for', status: 'status' },
        ).catch((e) => console.error('[availability assign] pool audit failed:', e));
      }
    } catch (poolSyncErr) {
      console.error('[availability assign] pool sync failed:', poolSyncErr);
    }

    // DATA CONSISTENCY: cascade to the canonical vehicle_statuses store so
    // Command Center disposition counts stay fresh. Best-effort — a missing
    // vehicles row or invalid transition must never fail the assign.
    if (mode !== 'extend') try {
      const vehicle = await db.vehicle.findUnique({
        where: { vehicleNumber: vehicleNo },
        select: { id: true },
      });
      if (vehicle) {
        await changeVehicleStatus({
          vehicleId: vehicle.id,
          newCode: 'RESERVED',
          source: 'VEHICLE_AVAILABILITY',
          actorUserId: user.userId,
        });
      } else {
        console.error(`[availability assign] No vehicles row for "${vehicleNo}" — skipped canonical sync`);
      }
    } catch (statusSyncErr) {
      console.error('[availability assign] canonical status sync failed:', statusSyncErr);
    }

    return NextResponse.json({ success: true, data: { coverMode: mode, root: replacementFor }, ...holdResponseExtra(holdGuard) });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
