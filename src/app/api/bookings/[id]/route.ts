import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { db } from '@/server/db';
import { logActionAudit } from '@/server/audit';
import { z } from 'zod';
import {
  composeBookingNotes, formatJobCodeLine, GUEST_NAME_MAX, GUEST_PHONE_RE, isJobTypeComplete, JOB_TYPES, jobCodeOf, MAX_STOPS_PER_LEG,
  minutesBetween, OPTION_NAME_MAX, PICKUP_TIME_RE, SERVICE_TYPES, VEHICLE_NAME_MAX, transferDropoffDate,
} from '@/lib/limousineTrip';
import { additionalItemsShape, limousineHeaderLines, loadEditableLimousineJob, malaysiaDestinationSchema, malaysiaRuleError, mileageRuleError, mileageShape, optionName, tripStopSchema } from '@/server/limousineJobs';

const TRANSITIONS: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const updateSchema = z.object({
  status: z.string().max(20),
});

/** Each lifecycle transition is its own grantable action. */
const STATUS_ACTIONS: Record<string, string> = {
  CONFIRMED: 'confirm',
  ACTIVE: 'activate',
  COMPLETED: 'complete',
  CANCELLED: 'cancel',
};

/** Pre-v2 allowlist for booking writes (was login-only). */
const BOOKING_ROLES = ['super_admin', 'branch_manager', 'cce', 'customer_service'] as const;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const action = STATUS_ACTIONS[parsed.data.status];
    if (!action) {
      return NextResponse.json({ success: false, error: `Unsupported status ${parsed.data.status}` }, { status: 400 });
    }
    const user = await requireModuleAction(request, 'bookings', action, { legacyRoles: [...BOOKING_ROLES] });

    const pool = await getPool();

    // Get current booking
    const current = await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .query('SELECT id, assetnum, status FROM bookings WHERE id = @id');

    if (current.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    const booking = current.recordset[0];
    const allowed = TRANSITIONS[booking.status] ?? [];

    if (!allowed.includes(parsed.data.status)) {
      return NextResponse.json(
        { success: false, error: `Cannot transition from ${booking.status} to ${parsed.data.status}` },
        { status: 400 },
      );
    }

    // Update booking status
    await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('status', sql.VarChar(20), parsed.data.status)
      .input('updated_by', sql.Int, user.userId)
      .query('UPDATE bookings SET status = @status, updated_at = GETDATE(), updated_by = @updated_by WHERE id = @id');

    logActionAudit(user, {
      action: 'UPDATE', module: 'bookings', recordTable: 'bookings', recordId: String(id),
      fieldName: 'status', oldValue: booking.status, newValue: parsed.data.status,
      summary: `Booking for ${booking.assetnum} moved ${booking.status} → ${parsed.data.status}`,
    }).catch((e) => console.error('[bookings PATCH] audit failed:', e));

    // Side effects based on new status
    const vehicleNumber = booking.assetnum;

    if (parsed.data.status === 'CONFIRMED') {
      // Reserve vehicle
      const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber } });
      if (vehicle) {
        await changeVehicleStatus({
          vehicleId: vehicle.id,
          newCode: 'RESERVED',
          source: 'BOOKING',
          actorUserId: user.userId,
          notes: `Reserved for booking ${id}`,
        }).catch(() => {});
      }
    }

    if (parsed.data.status === 'ACTIVE') {
      // Vehicle out — change to SHORT_TERM
      const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber } });
      if (vehicle) {
        await changeVehicleStatus({
          vehicleId: vehicle.id,
          newCode: 'SHORT_TERM',
          source: 'BOOKING',
          actorUserId: user.userId,
          notes: `Booking ${id} activated`,
        }).catch(() => {});
      }
    }

    if (parsed.data.status === 'COMPLETED') {
      // Vehicle returned — pending close
      const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber } });
      if (vehicle) {
        await changeVehicleStatus({
          vehicleId: vehicle.id,
          newCode: 'PENDING_CLOSE',
          source: 'BOOKING',
          actorUserId: user.userId,
          notes: `Booking ${id} completed`,
        }).catch(() => {});
      }
    }

    if (parsed.data.status === 'CANCELLED') {
      // Release reservation
      const vehicle = await db.vehicle.findUnique({ where: { vehicleNumber } });
      if (vehicle) {
        await changeVehicleStatus({
          vehicleId: vehicle.id,
          newCode: 'AVAILABLE',
          source: 'BOOKING',
          actorUserId: user.userId,
          notes: `Booking ${id} cancelled`,
        }).catch(() => {});
      }
    }

    return NextResponse.json({ success: true, data: { status: parsed.data.status } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to update booking' }, { status: 500 });
  }
}

/** Limousine Edit job — the full New Job payload (the job code is not editable). */
const editSchema = z.object({
  customerName: z.string().min(1).max(200),
  customerCode: z.string().max(50).default(''),
  serviceType: z.enum(SERVICE_TYPES),
  pickupDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pickup date must be YYYY-MM-DD'),
  pickupTime: z.string().regex(PICKUP_TIME_RE, 'Pickup time must be HH:MM'),
  // Required for Disposal; optional for Transfer.
  dropoffTime: z.string().regex(PICKUP_TIME_RE, 'Dropoff time must be HH:MM').optional(),
  // Disposal only — stored as the booking's end_date.
  dropoffDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dropoff date must be YYYY-MM-DD').optional(),
  guestName: z.string().trim().max(GUEST_NAME_MAX).regex(/^[^\r\n]*$/, 'Guest name must be one line').optional(),
  guestPhone: z.string().transform((v) => v.replace(/[\s-]/g, ''))
    .refine((v) => v === '' || GUEST_PHONE_RE.test(v), 'Guest phone must contain 7 to 20 digits').optional(),
  notes: z.string().max(2000).optional(),
  // Optional and may be partial — Assigned once every field is filled.
  jobType: z.enum(JOB_TYPES).optional(),
  driverName: optionName(OPTION_NAME_MAX).optional(),
  vehicleName: optionName(VEHICLE_NAME_MAX).optional(),
  sourceName: optionName(OPTION_NAME_MAX).optional(),
  vehicleType: optionName(OPTION_NAME_MAX).optional(),
  // Disposal + job type only (ignored otherwise).
  chauffeurOnly: z.boolean().optional(),
  // Disposal only — set = a Malaysia Disposal to that destination.
  malaysiaDestination: malaysiaDestinationSchema.optional(),
  // Additional items — booster / baby seats, outside-city-area pickup/dropoff.
  ...additionalItemsShape,
  // In-House start / end mileage (whole numbers).
  ...mileageShape,
  pickups: z.array(tripStopSchema).min(1).max(MAX_STOPS_PER_LEG, `At most ${MAX_STOPS_PER_LEG} pickups`),
  // Empty for a Disposal (no dropoff location); a Transfer needs at least one.
  dropoffs: z.array(tripStopSchema).max(MAX_STOPS_PER_LEG, `At most ${MAX_STOPS_PER_LEG} dropoffs`),
  // Edit Job → Status: Completed. Marks an Assigned job Completed now (it stays Completed).
  complete: z.boolean().optional(),
}).refine(
  (b) => b.serviceType === 'DISPOSAL' || b.dropoffs.length > 0,
  { message: 'Pickup and Dropoff each need Airport/Non-airport and a detail' },
).refine(
  (b) => b.serviceType !== 'DISPOSAL' || Boolean(b.dropoffDate && b.dropoffTime),
  { message: 'Disposal jobs need an end date and time' },
).refine(
  (b) => b.serviceType !== 'DISPOSAL' || !b.dropoffDate || !b.dropoffTime || minutesBetween(b.pickupDate, b.pickupTime, b.dropoffDate, b.dropoffTime) > 0,
  { message: 'The end must be after the start' },
).refine(
  (b) => !b.dropoffTime || b.serviceType !== 'TRANSFER' || Boolean(b.pickupDate && b.pickupTime),
  { message: 'Transfer dropoff time needs a pickup date and time' },
).superRefine((b, ctx) => {
  const error = malaysiaRuleError(b) ?? mileageRuleError(b);
  if (error) ctx.addIssue({ code: 'custom', message: error });
});

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'edit', { legacyRoles: [...BOOKING_ROLES] });
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = editSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    // A Completed job can still be edited — it stays Completed.
    const loaded = await loadEditableLimousineJob(id, { allowCompleted: true });
    if ('error' in loaded) return NextResponse.json({ success: false, error: loaded.error }, { status: loaded.status });
    const { pool, job, completed } = loaded;

    const d = parsed.data;
    // Only an Assigned job (every Job type field filled, as saved now) can be marked Completed.
    const completing = Boolean(d.complete) && !completed;
    if (completing && !isJobTypeComplete({
      jobType: d.jobType ?? null, driverName: d.driverName ?? '', vehicleName: d.vehicleName ?? '',
      sourceName: d.sourceName ?? '', vehicleType: d.vehicleType ?? '',
    })) {
      return NextResponse.json({ success: false, error: 'Only an Assigned job can be marked Completed — fill every Assignment field first' }, { status: 400 });
    }
    // The job code is fixed at creation — carry it over unchanged.
    const jobCode = jobCodeOf(job.notes);
    const notes = composeBookingNotes([...(jobCode ? [formatJobCodeLine(jobCode)] : []), ...limousineHeaderLines(d)], d.notes);
    const assetnum = d.jobType === 'IN_HOUSE' && d.vehicleName ? d.vehicleName : '';

    const updated = await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('assetnum', sql.VarChar(50), assetnum)
      .input('customer_name', sql.VarChar(200), d.customerName)
      .input('customer_code', sql.VarChar(50), d.customerCode)
      .input('pickup_date', sql.Date, new Date(d.pickupDate))
      .input('end_date', sql.Date, new Date(
        (d.serviceType === 'DISPOSAL' && d.dropoffDate)
        || (d.serviceType === 'TRANSFER' && d.dropoffTime ? transferDropoffDate(d.pickupDate, d.pickupTime, d.dropoffTime) : null)
        || d.pickupDate,
      ))
      .input('notes', sql.NVarChar, notes)
      .input('updated_by', sql.Int, user.userId)
      .input('loaded_status', sql.VarChar(20), job.status)
      .input('new_status', sql.VarChar(20), completed || completing ? 'COMPLETED' : job.status)
      .query(`
        UPDATE bookings
        SET assetnum = @assetnum, customer_name = @customer_name,
            customer_code = COALESCE(NULLIF(@customer_code, ''), customer_code),
            start_date = @pickup_date, end_date = @end_date, notes = @notes,
            status = @new_status,
            updated_at = GETDATE(), updated_by = @updated_by
        WHERE id = @id AND status = @loaded_status
      `);
    if (!updated.rowsAffected[0]) {
      return NextResponse.json({ success: false, error: 'The job changed status while you were editing — reload and try again' }, { status: 409 });
    }

    logActionAudit(user, {
      action: 'UPDATE', module: 'bookings', recordTable: 'bookings', recordId: String(id),
      fieldName: 'bookingNotes', oldValue: job.notes ?? undefined, newValue: notes,
      summary: `Edited limousine job ${jobCode ? `#${jobCode}` : id} — ${d.customerName}`,
    }).catch((e) => console.error('[bookings PUT] audit failed:', e));
    if (completing) {
      logActionAudit(user, {
        action: 'UPDATE', module: 'bookings', recordTable: 'bookings', recordId: String(id),
        fieldName: 'status', oldValue: job.status, newValue: 'COMPLETED',
        summary: `Marked limousine job ${jobCode ? `#${jobCode}` : id} Completed`,
      }).catch((e) => console.error('[bookings PUT] completion audit failed:', e));
    }

    return NextResponse.json({ success: true, data: { id, jobCode, completed: completed || completing } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[bookings PUT] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to update job' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'delete', { legacyRoles: [...BOOKING_ROLES] });
    const { id } = await params;

    const loaded = await loadEditableLimousineJob(id);
    if ('error' in loaded) return NextResponse.json({ success: false, error: loaded.error }, { status: loaded.status });
    const { pool, job } = loaded;

    try {
      // The job's charge lines go with it (no FK cascade — see
      // scripts/add-limousine-job-charges-table.ts). One batch = one transaction.
      const deleted = await pool.request()
        .input('id', sql.UniqueIdentifier, id)
        .query<{ deleted: number }>(`
          SET XACT_ABORT ON;
          BEGIN TRANSACTION;
          DELETE FROM bookings WHERE id = @id AND status = 'PENDING';
          DECLARE @deleted INT = @@ROWCOUNT;
          IF @deleted > 0 AND OBJECT_ID('dbo.fc_limousine_job_charges', 'U') IS NOT NULL
            DELETE FROM dbo.fc_limousine_job_charges WHERE booking_id = @id;
          IF @deleted > 0 AND OBJECT_ID('dbo.fc_limousine_job_cancellations', 'U') IS NOT NULL
            DELETE FROM dbo.fc_limousine_job_cancellations WHERE booking_id = @id;
          IF @deleted > 0 AND OBJECT_ID('dbo.fc_limousine_job_subcon_costs', 'U') IS NOT NULL
            DELETE FROM dbo.fc_limousine_job_subcon_costs WHERE booking_id = @id;
          IF @deleted > 0 AND OBJECT_ID('dbo.fc_limousine_job_documents', 'U') IS NOT NULL
            DELETE FROM dbo.fc_limousine_job_documents WHERE booking_id = @id;
          -- A deleted job's Limousine credit goes back to its Master contract.
          IF @deleted > 0 AND OBJECT_ID('dbo.fc_limousine_master_credit_claims', 'U') IS NOT NULL
            DELETE FROM dbo.fc_limousine_master_credit_claims WHERE booking_id = @id;
          COMMIT TRANSACTION;
          SELECT @deleted AS deleted;
        `);
      if (!deleted.recordset[0]?.deleted) {
        return NextResponse.json({ success: false, error: 'The job changed status — reload and try again' }, { status: 409 });
      }
    } catch (error) {
      // 547 = FK violation: an inspection / rental event / voucher points at this booking.
      if ((error as { number?: number }).number === 547) {
        return NextResponse.json({ success: false, error: 'This job has linked records (inspection, voucher…) and cannot be deleted' }, { status: 409 });
      }
      throw error;
    }

    const jobCode = jobCodeOf(job.notes);
    logActionAudit(user, {
      action: 'DELETE', module: 'bookings', recordTable: 'bookings', recordId: String(id),
      fieldName: 'bookingNotes', oldValue: job.notes ?? undefined,
      summary: `Deleted limousine job ${jobCode ? `#${jobCode}` : id}`,
    }).catch((e) => console.error('[bookings DELETE] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[bookings DELETE] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to delete job' }, { status: 500 });
  }
}
