import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import { logPatchAudit } from '@/server/audit';
import { rolesOf } from '@/types/auth';
import { filterEditableFields, canViewModule } from '@/server/fieldPermissions';
import { requireModuleCreate } from '@/server/accessControl';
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
  releaseCoverEvents,
} from '@/server/replacements/chain';
import { assignReasonSchema, encodeReplacementReason } from '@/lib/replacementReasons';
import { findRentalLaneJobsByCover, recordRentalStateFlip } from '@/server/detailing/rentalState';
import {
  BOOKING_CLEAR, guardBooking, holdResponseExtra, recordBookingOverride, type BookingGuard,
} from '@/server/accidents/bookingHold';

/**
 * Maps a Replacement Pool status (the values surfaced by the replacements page
 * and the GET summary query) to the canonical vehicle_statuses code vocabulary
 * (see src/server/status/transitions.ts: VEHICLE_STATUS_CODES). Only 1:1 clean
 * equivalents are listed — any pool status without a clean canonical match is
 * intentionally absent and is skipped by the sync (no forced/guessed mapping).
 *
 * Skipped (no clean canonical equivalent): none of the current pool statuses.
 * The canonical-only codes PENDING_CLOSE / PENDING_QC / BREAKDOWN have no pool
 * status that maps to them, which is expected — the pool never produces them.
 */
const POOL_STATUS_TO_CANONICAL: Record<string, string> = {
  Available: 'AVAILABLE',
  Replacement: 'REPLACEMENT_OUT',
  Workshop: 'WORKSHOP',
  'Short Term': 'SHORT_TERM',
  'Reserved For Replacement': 'RESERVED',
};

const EDITABLE_FIELDS: Record<string, string> = {
  allocation: 'allocation', category: 'category', obuUnit: 'obu_unit', vehicle: 'vehicle',
  makeModel: 'make_model', colour: 'colour', ord: 'ord', status: 'status',
  newRemarks: 'new_remarks', vepInstall: 'vep_install', dateOut: 'date_out',
  dateReadyToReturn: 'date_ready_to_return', remarks: 'remarks',
  carParkLocation: 'car_park_location', carParkDriver: 'car_park_driver',
  inCarCamera: 'in_car_camera', ownership: 'ownership', mileage: 'mileage',
  location: 'location', replacementReason: 'replacement_reason', le: 'le',
  customer: 'customer', reservationDate: 'reservation_date',
  testDriveDate: 'test_drive_date', rollOutDate: 'roll_out_date',
  rentalPeriodSt: 'rental_period_st', rentalPeriodLt: 'rental_period_lt',
  replacementFor: 'replacement_for',
};

const orNull = (v?: string) => (v ? v : null);

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'vehicle-availability'))) {
      return NextResponse.json({ success: false, error: 'No permission to view the replacement pool' }, { status: 403 });
    }

    const url = new URL(request.url);
    const status = url.searchParams.get('status') || '';
    const search = url.searchParams.get('q') || '';

    const pool = await getReadPool();
    const req = pool.request();

    const conditions: string[] = [];
    let pi = 0;
    if (status) { req.input(`s${pi}`, sql.NVarChar, status); conditions.push(`rp.status = @s${pi}`); pi++; }
    if (search) {
      req.input(`q${pi}`, sql.NVarChar, `%${search}%`);
      conditions.push(`(rp.vehicle LIKE @q${pi} OR rp.replacement_for LIKE @q${pi} OR rp.make_model LIKE @q${pi} OR rp.allocation LIKE @q${pi} OR rp.customer LIKE @q${pi} OR fl.customer_name LIKE @q${pi} OR rp.remarks LIKE @q${pi})`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Join fc_fleet_listing twice: on replacement_for = vehicle_no so the
    // customer column reflects the fleet vehicle's owner, and on the pool
    // vehicle itself so Make & Model stays consistent with Fleet listing
    // across the web.
    const result = await req.query(`
      SELECT rp.*,
        CASE WHEN rp.date_out IS NOT NULL THEN DATEDIFF(day, rp.date_out, GETDATE()) ELSE NULL END AS days_out,
        fl.customer_name AS derived_customer,
        self.model AS fleet_model
      FROM fc_replacement_pool rp
      LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = rp.replacement_for
      LEFT JOIN fc_fleet_listing self ON self.vehicle_no = rp.vehicle
      ${where}
      ORDER BY rp.category, rp.allocation, rp.vehicle
    `);

    // Get summary stats
    const stats = await pool.request().query(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'Available' THEN 1 ELSE 0 END) AS available,
        SUM(CASE WHEN status = 'Replacement' THEN 1 ELSE 0 END) AS replacementOut,
        SUM(CASE WHEN status = 'Workshop' THEN 1 ELSE 0 END) AS workshop,
        SUM(CASE WHEN status = 'Reserved For Replacement' THEN 1 ELSE 0 END) AS reserved,
        SUM(CASE WHEN status = 'Short Term' THEN 1 ELSE 0 END) AS shortTerm
      FROM fc_replacement_pool
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      allocation: r.allocation,
      category: r.category,
      obuUnit: r.obu_unit,
      vehicle: r.vehicle,
      // Fleet listing is the master for Make & Model — sheet text is fallback.
      makeModel: r.fleet_model ?? r.make_model,
      colour: r.colour,
      ord: r.ord,
      status: r.status,
      newRemarks: r.new_remarks,
      vepInstall: r.vep_install,
      dateOut: r.date_out,
      daysOut: r.days_out,
      dateReadyToReturn: r.date_ready_to_return,
      remarks: r.remarks,
      carParkLocation: r.car_park_location,
      carParkDriver: r.car_park_driver,
      inCarCamera: r.in_car_camera,
      ownership: r.ownership,
      mileage: r.mileage,
      location: r.location,
      replacementReason: r.replacement_reason,
      le: r.le,
      customer: r.derived_customer ?? r.customer,
      reservationDate: r.reservation_date,
      testDriveDate: r.test_drive_date,
      rollOutDate: r.roll_out_date,
      rentalPeriodSt: r.rental_period_st,
      rentalPeriodLt: r.rental_period_lt,
      replacementFor: r.replacement_for,
    }));

    return NextResponse.json({ success: true, data, stats: stats.recordset[0] });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

// ── POST /api/fleet/replacements — add a vehicle to the Replacement Pool ───

// Max lengths match the move-to-pool INSERT bindings.
const createPoolSchema = z.object({
  vehicle: z
    .string()
    .trim()
    .min(1, 'Vehicle is required')
    .max(50)
    .transform((v) => v.toUpperCase()),
  makeModel: z.string().trim().max(255).optional(),
  colour: z.string().trim().max(50).optional(),
  status: z.string().trim().max(60).optional(),
  ownership: z.string().trim().max(100).optional(),
  location: z.string().trim().max(100).optional(),
  carParkLocation: z.string().trim().max(100).optional(),
  remarks: z.string().trim().max(1000).optional(),
  customer: z.string().trim().max(255).optional(),
  le: z.string().trim().max(100).optional(),
  mileage: z.number().int().optional(),
  /** Pool allocation band; omitted = Unallocated. */
  category: z.string().trim().max(60).optional(),
});

export async function POST(request: NextRequest) {
  try {
    // Settings → Access Control "Create" grant; falls back to the pre-v2 role
    // allowlist until the policy marker is seeded.
    await requireModuleCreate(request, 'vehicle-availability', {
      legacyRoles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'],
    });

    const parsed = createPoolSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const d = parsed.data;
    const vehicleNo = d.vehicle;

    const pool = await getPool();

    // A plate lives in exactly one register — refuse if it's already in the
    // pool or in the Vehicle Availability register.
    const poolDupe = await pool.request()
      .input('veh', sql.NVarChar(50), vehicleNo)
      .query('SELECT TOP 1 id FROM fc_replacement_pool WHERE UPPER(vehicle) = @veh');
    if (poolDupe.recordset.length > 0) {
      return NextResponse.json(
        { success: false, error: `${vehicleNo} is already in the Replacement Pool` },
        { status: 409 },
      );
    }
    const availDupe = await pool.request()
      .input('veh', sql.NVarChar(20), vehicleNo)
      .query('SELECT TOP 1 id FROM fc_vehicle_availability WHERE UPPER(vehicle_no) = @veh');
    if (availDupe.recordset.length > 0) {
      return NextResponse.json(
        { success: false, error: `${vehicleNo} is already in the Vehicle Availability register` },
        { status: 409 },
      );
    }

    const poolId = `rp_${randomBytes(12).toString('hex')}`;
    await pool.request()
      .input('id', sql.NVarChar(100), poolId)
      .input('vehicle', sql.NVarChar(50), vehicleNo)
      .input('mm', sql.NVarChar(255), orNull(d.makeModel))
      .input('colour', sql.NVarChar(50), orNull(d.colour))
      .input('status', sql.NVarChar(60), d.status || 'Available')
      .input('own', sql.NVarChar(100), orNull(d.ownership))
      .input('location', sql.NVarChar(100), orNull(d.location))
      .input('cpl', sql.NVarChar(100), orNull(d.carParkLocation))
      .input('remarks', sql.NVarChar(1000), orNull(d.remarks))
      .input('customer', sql.NVarChar(255), orNull(d.customer))
      .input('le', sql.NVarChar(100), orNull(d.le))
      .input('mileage', sql.Int, d.mileage ?? null)
      .input('category', sql.NVarChar(60), orNull(d.category))
      .query(`
        INSERT INTO fc_replacement_pool (
          id, vehicle, make_model, colour, status, ownership, location,
          car_park_location, remarks, customer, le, mileage, category, replacement_for,
          created_at, updated_at
        ) VALUES (
          @id, @vehicle, @mm, @colour, @status, @own, @location,
          @cpl, @remarks, @customer, @le, @mileage, @category, NULL,
          GETDATE(), GETDATE()
        )
      `);

    return NextResponse.json({ success: true, data: { id: poolId } }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[replacements POST]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    // The chain controls (reason, released status, breakdown case) and
    // detailingJobId — which pins the Command Center sync to the exact job the
    // CCE assigned from — are not fc_replacement_pool columns, so pull them out
    // before the field filter.
    const {
      id,
      reasonCode: rawReasonCode,
      reasonNote: rawReasonNote,
      breakdownCaseId: rawBreakdownCaseId,
      swapReason,
      releasedStatus,
      coverMode: rawCoverMode,
      detailingJobId: rawDetailingJobId,
      accidentHoldOverride,
      ...rawFields
    } = body;
    if (!id) return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });

    // Validate the reason vocabulary at the boundary — never trust the client.
    const parsedReason = assignReasonSchema.safeParse({
      ...(typeof rawReasonCode === 'string' ? { reasonCode: rawReasonCode } : {}),
      ...(typeof rawReasonNote === 'string' ? { reasonNote: rawReasonNote } : {}),
    });
    if (!parsedReason.success) {
      return NextResponse.json(
        { success: false, error: parsedReason.error.issues[0].message },
        { status: 400 },
      );
    }
    // Structured reason wins; the legacy free-text field is still honoured.
    const chainReason =
      encodeReplacementReason(parsedReason.data.reasonCode, parsedReason.data.reasonNote) ??
      (typeof swapReason === 'string' && swapReason.trim() ? swapReason.trim() : null);
    const breakdownCaseId =
      typeof rawBreakdownCaseId === 'string' && rawBreakdownCaseId.trim()
        ? rawBreakdownCaseId.trim().slice(0, 100)
        : null;

    // Field-level RBAC (Settings → Read & Write Access, module
    // vehicle-availability) — deny-by-default like detailing/fleet.
    const { allowed: fields, denied } = await filterEditableFields(
      rolesOf(user),
      'vehicle-availability',
      rawFields,
      EDITABLE_FIELDS,
    );
    // Strict: any denied field rejects the whole PATCH — no silent partial
    // saves (an assign flow sending replacementFor+status must apply whole).
    if (denied.length > 0) {
      return NextResponse.json({ success: false, error: `No permission to edit: ${denied.join(', ')}` }, { status: 403 });
    }
    const detailingJobId =
      typeof rawDetailingJobId === 'string' && rawDetailingJobId.trim()
        ? rawDetailingJobId.trim().slice(0, 100)
        : null;

    // Auto-derive status on replacementFor mutation when caller did not specify status.
    //   replacementFor → non-empty  ⇒  status = 'Reserved For Replacement'
    //     (assignment only RESERVES the vehicle; it flips to 'Replacement'
    //      when the CCR taps Drive Out on the mobile job)
    //   replacementFor → empty/null ⇒  status = 'Available'
    // Explicit `status` in payload always wins to preserve manual overrides.
    const callerSetStatus = 'status' in fields;
    if ('replacementFor' in fields && !callerSetStatus) {
      const v = fields.replacementFor;
      const nonEmpty = v != null && String(v).trim() !== '';
      fields.status = nonEmpty ? 'Reserved For Replacement' : 'Available';
    }

    const pool = await getPool();
    const actorName = user.email;

    // ── Replacement chain (assign path) ────────────────────────────────────
    // Resolve the ROOT contract vehicle (the target may itself be a covering
    // vehicle — "C replaces B which covers A" ⇒ root = A). A cover that is
    // already out for other roots either EXTENDS (keeps them — the default:
    // VEH12 covers Veh 1 and now Veh 2 as well) or SWAPS (drops them). The
    // root invariant — one active cover per root — always holds.
    const coverMode: 'swap' | 'extend' | null =
      rawCoverMode === 'swap' ? 'swap' : rawCoverMode === 'extend' ? 'extend' : null;
    let chainHop: { root: string; replaced: string | null; mode: 'swap' | 'extend' | 'none' } | null = null;
    let holdGuard: BookingGuard = BOOKING_CLEAR;
    const rawReplacementFor = 'replacementFor' in fields ? String(fields.replacementFor ?? '').trim() : '';
    if (rawReplacementFor) {
      const selfRow = await pool.request()
        .input('rid', sql.NVarChar(100), id)
        .query('SELECT vehicle FROM fc_replacement_pool WHERE id = @rid');
      const selfVehicle: string | null = selfRow.recordset[0]?.vehicle ?? null;
      const self = selfVehicle ? String(selfVehicle).trim().toUpperCase() : null;

      // Accident booking guard (flag-gated): this pool vehicle is going out on cover.
      holdGuard = await guardBooking(user, [self], accidentHoldOverride);
      if (!holdGuard.ok) return holdGuard.response;

      const resolution = await resolveRoot(pool, rawReplacementFor);
      if (resolution.kind === 'ambiguous') {
        return NextResponse.json(
          { success: false, error: `${rawReplacementFor.toUpperCase()} covers ${resolution.roots.join(', ')} — pick which one` },
          { status: 400 },
        );
      }
      const root = resolution.root;
      if (self && self === root) {
        return NextResponse.json({ success: false, error: `${self} cannot cover itself` }, { status: 400 });
      }

      // What this cover already holds — decides extend vs swap.
      const selfOpen = self ? await getOpenCoversOf(pool, self) : [];
      if (selfOpen.some((o) => o.rootVehicle === root)) {
        return NextResponse.json({ success: false, error: `${self} already covers ${root}` }, { status: 409 });
      }
      const otherRoots = selfOpen.map((o) => o.rootVehicle);
      const mode: 'swap' | 'extend' | 'none' = otherRoots.length > 0 ? (coverMode ?? 'extend') : 'none';

      // An override is audited before the first write of the assign (every mode).
      const overrideAuditFailed = await recordBookingOverride(holdGuard, user, { where: 'Replacement assign (pool)', ref: `cover for ${root}` });
      if (overrideAuditFailed) return overrideAuditFailed;

      if (mode === 'swap' && self) {
        await closeCoverEvents(pool, self, otherRoots, actorName, typeof releasedStatus === 'string' ? releasedStatus : null);
      }
      if (mode === 'extend') {
        // Keep the primary root and the current status — the cover is already out.
        delete fields.replacementFor;
        if (!callerSetStatus) delete fields.status;
      } else {
        fields.replacementFor = root;
      }

      // Root invariant: one active cover per root — release whoever else holds it.
      const prev = await getActiveCover(pool, root);
      const replaced = prev && self && prev.coveringVehicle.toUpperCase() !== self ? prev.coveringVehicle : null;
      if (replaced) {
        await releasePreviousCover(pool, replaced, {
          releasedBy: actorName,
          releasedStatus: typeof releasedStatus === 'string' ? releasedStatus : null,
        });
      }
      chainHop = { root, replaced, mode };
    }
    const req = pool.request();
    req.input('id', sql.NVarChar(100), id);

    const setClauses: string[] = [];
    let pi = 0;
    for (const [key, value] of Object.entries(fields)) {
      const col = EDITABLE_FIELDS[key];
      if (!col) continue;
      const p = `p${pi++}`;
      setClauses.push(`${col} = @${p}`);
      req.input(p, sql.NVarChar, value == null ? null : String(value));
    }

    if (setClauses.length === 0 && !chainHop) {
      return NextResponse.json({ success: false, error: 'No valid fields' }, { status: 400 });
    }
    if (setClauses.length > 0) {
      setClauses.push('updated_at = GETDATE()');
      await req.query(`UPDATE fc_replacement_pool SET ${setClauses.join(', ')} WHERE id = @id`);
    }

    // Audit log — best-effort, non-blocking.
    logPatchAudit(
      user,
      'replacements',
      'fc_replacement_pool',
      id,
      fields as Record<string, string>,
      EDITABLE_FIELDS,
    ).catch((e) => console.error('[replacements PATCH] audit failed:', e));

    // Replacement chain: record the hop / close events. Best-effort.
    try {
      const selfRow = await pool.request()
        .input('rid', sql.NVarChar(100), id)
        .query('SELECT vehicle FROM fc_replacement_pool WHERE id = @rid');
      const selfVehicle: string | null = selfRow.recordset[0]?.vehicle ?? null;
      if (selfVehicle && chainHop) {
        await recordAssignment(pool, {
          rootVehicle: chainHop.root,
          coveringVehicle: selfVehicle,
          replacedVehicle: chainHop.replaced,
          reason: chainReason,
          source: 'POOL',
          breakdownCaseId,
          assignedBy: actorName,
        });
        // One active cover per root: sweep any other pool row still pointing
        // at it (assignments that predate or bypassed the events table).
        await releaseOtherCovers(
          pool,
          chainHop.root,
          String(selfVehicle),
          actorName,
          typeof releasedStatus === 'string' ? releasedStatus : null,
        );
        // Multi-root cover: primary root + availability replacement_info are
        // derived from the open events, never from this one PATCH.
        if (chainHop.mode !== 'none') await reconcileCoverRow(pool, String(selfVehicle));
      } else if (
        selfVehicle &&
        (('replacementFor' in fields && !rawReplacementFor) || fields.status === 'Available')
      ) {
        // Cleared / returned to pool — close this vehicle's open events.
        await releaseCoverEvents(pool, String(selfVehicle), actorName, 'Available');
      }
    } catch (chainErr) {
      console.error('[replacements PATCH] chain event failed:', chainErr);
    }

    // DATA CONSISTENCY: sync the pool status change to the canonical
    // vehicle_statuses store so Command Center disposition (which group-bys
    // vehicle_statuses) does not show a stale count. Best-effort only — a
    // missing vehicles row, an unmapped pool status, or an invalid canonical
    // transition must never fail the pool update or alter its response.
    if (typeof fields.status === 'string') {
      const canonicalCode = POOL_STATUS_TO_CANONICAL[fields.status];
      if (canonicalCode) {
        try {
          // fc_replacement_pool.vehicle is the unit being dispositioned. It
          // links to vehicles.vehicle_number (which is @unique).
          const selfResult = await pool.request()
            .input('rid', sql.NVarChar(100), id)
            .query('SELECT vehicle FROM fc_replacement_pool WHERE id = @rid');
          const poolVehicleNumber = selfResult.recordset[0]?.vehicle;

          if (poolVehicleNumber) {
            const vehicle = await db.vehicle.findUnique({
              where: { vehicleNumber: String(poolVehicleNumber).trim() },
              select: { id: true },
            });

            if (vehicle) {
              await changeVehicleStatus({
                vehicleId: vehicle.id,
                newCode: canonicalCode,
                source: 'REPLACEMENT_POOL',
                actorUserId: user.userId,
              });
            } else {
              console.error(`[replacement status sync] No vehicles row for "${poolVehicleNumber}" — skipped canonical sync`);
            }
          }
        } catch (statusSyncErr) {
          // Includes invalid-transition errors thrown by changeVehicleStatus —
          // intentionally swallowed so the pool update still succeeds.
          console.error('[replacement status sync] Failed:', statusSyncErr);
        }
      }
    }

    // When status leaves the replacement family (Available, Workshop, Pending
    // QC, ...), the vehicle is no longer covering anyone — auto-clear
    // replacementFor + sync the clear to Command Center.
    const REPLACEMENT_STATUSES = new Set(['Replacement', 'Reserved For Replacement']);
    if (typeof fields.status === 'string' && !REPLACEMENT_STATUSES.has(fields.status) && !rawReplacementFor) {
      try {
        const selfResult = await pool.request()
          .input('rid', sql.NVarChar(100), id)
          .query('SELECT vehicle, replacement_for FROM fc_replacement_pool WHERE id = @rid');
        const self = selfResult.recordset[0];
        if (self?.replacement_for) {
          // Clear replacementFor
          await pool.request()
            .input('rid2', sql.NVarChar(100), id)
            .query("UPDATE fc_replacement_pool SET replacement_for = NULL, updated_at = GETDATE() WHERE id = @rid2");
          // Clear Command Center detailing job — but COMPLETED jobs keep their
          // replacement_vehicle as a historical record (the admin freeing the
          // vehicle back to Available must not erase what covered the job).
          if (self.vehicle) {
            await pool.request()
              .input('rv', sql.NVarChar(50), self.vehicle)
              .query(`
                UPDATE fc_detailing_jobs
                SET replacement_vehicle = NULL, replacement_vehicle_model = NULL, rpl_veh_location = NULL, updated_at = GETDATE()
                WHERE replacement_vehicle = @rv
                  AND (status IS NULL OR status <> 'COMPLETED')
              `);
            // Close the chain event with the status the vehicle moved to.
            await releaseCoverEvents(pool, String(self.vehicle), actorName, fields.status);
          }
        }
      } catch (err) {
        console.error('[replacement status→Available clear]', err);
      }
    }

    // Sync to Command Center: when replacementFor changes, update detailing job's replacement_vehicle
    if ('replacementFor' in fields || chainHop) {
      try {
        const replacementFor = chainHop
          ? chainHop.root
          : fields.replacementFor ? String(fields.replacementFor).trim().toUpperCase() : null;

        // Get this replacement pool vehicle's number
        const selfResult = await pool.request()
          .input('rid', sql.NVarChar(100), id)
          .query('SELECT vehicle FROM fc_replacement_pool WHERE id = @rid');
        const selfVehicle = selfResult.recordset[0]?.vehicle;

        if (selfVehicle && replacementFor) {
          // Get pool vehicle's model and location for sync — Fleet listing is
          // the master for Make & Model, sheet text is fallback.
          const infoResult = await pool.request()
            .input('rid2', sql.NVarChar(100), id)
            .query(`
              SELECT COALESCE(fl.model, rp.make_model) AS make_model, rp.car_park_location
              FROM fc_replacement_pool rp
              LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = rp.vehicle
              WHERE rp.id = @rid2
            `);
          const info = infoResult.recordset[0];
          const model = info?.make_model || null;
          const location = info?.car_park_location || null;

          // Update the exact job the CCE assigned from when the caller sent
          // one; otherwise fall back to the most recent job for the vehicle
          // (a vehicle can hold several open jobs — date-sorted guessing
          // picked the wrong one).
          const result = await pool.request()
            .input('veh', sql.NVarChar(20), replacementFor)
            .input('rv', sql.NVarChar(50), selfVehicle)
            .input('rm', sql.NVarChar(255), model)
            .input('rl', sql.NVarChar(100), location)
            .input('jobId', sql.VarChar(100), detailingJobId)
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
            console.log(`[replacement sync] No detailing job found for ${replacementFor}`);
          }
          // Open Rental → Close Rental: any Open Rental job that now carries
          // this plate moves lanes (@/server/detailing/rentalState).
          await recordRentalStateFlip({
            jobIds: await findRentalLaneJobsByCover(pool, String(selfVehicle)),
            to: 'CLOSE_RENTAL',
            plate: String(selfVehicle),
            actorUserId: user.userId,
            actorEmail: user.email,
          });
        } else if (selfVehicle && !replacementFor) {
          // Cleared — find any detailing job that has this pool vehicle as
          // replacement and clear it. Capture the rental-lane jobs first;
          // once the plate is gone they cannot be matched.
          const rentalLaneJobIds = await findRentalLaneJobsByCover(pool, String(selfVehicle));
          await pool.request()
            .input('rv', sql.NVarChar(50), selfVehicle)
            .query(`
              UPDATE fc_detailing_jobs
              SET replacement_vehicle = NULL,
                  replacement_vehicle_model = NULL,
                  rpl_veh_location = NULL,
                  updated_at = GETDATE()
              WHERE replacement_vehicle = @rv
            `);
          // Close Rental → Open Rental.
          await recordRentalStateFlip({
            jobIds: rentalLaneJobIds,
            to: 'OPEN_RENTAL',
            plate: String(selfVehicle),
            actorUserId: user.userId,
            actorEmail: user.email,
          });
        }
      } catch (syncErr) {
        console.error('[replacement sync] Failed:', syncErr);
      }
    }

    // Keep the Vehicle Availability register (fc_vehicle_availability) in
    // sync with pool assignment state — same plate, update only. Best-effort;
    // never fails the pool update.
    if ('replacementFor' in fields || fields.status === 'Available') {
      try {
        const selfResult = await pool.request()
          .input('rid', sql.NVarChar(100), id)
          .query('SELECT vehicle, replacement_for FROM fc_replacement_pool WHERE id = @rid');
        const self = selfResult.recordset[0];
        if (self?.vehicle) {
          const assignedFor = self.replacement_for ? String(self.replacement_for).trim().toUpperCase() : null;
          if (assignedFor) {
            await pool.request()
              .input('veh', sql.NVarChar(20), self.vehicle)
              .input('info', sql.NVarChar(255), `Replacement for ${assignedFor}`)
              .input('out', sql.NVarChar(20), todaySg())
              .query(`
                UPDATE fc_vehicle_availability
                SET status = 'Replacement', replacement_info = @info, date_out = @out, updated_at = GETDATE()
                WHERE vehicle_no = @veh
              `);
          } else {
            await pool.request()
              .input('veh', sql.NVarChar(20), self.vehicle)
              .query(`
                UPDATE fc_vehicle_availability
                SET status = 'Available', replacement_info = NULL, date_out = NULL, updated_at = GETDATE()
                WHERE vehicle_no = @veh AND status = 'Replacement'
              `);
          }
        }
      } catch (availSyncErr) {
        console.error('[replacement availability sync] Failed:', availSyncErr);
      }
    }

    return NextResponse.json({
      success: true,
      data: chainHop ? { id, coverMode: chainHop.mode, root: chainHop.root } : { id },
      ...holdResponseExtra(holdGuard),
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
