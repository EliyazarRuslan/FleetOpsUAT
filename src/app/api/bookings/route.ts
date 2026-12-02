import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleCreate } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import { z } from 'zod';
import {
  composeBookingNotes, minutesBetween, GUEST_NAME_MAX, GUEST_PHONE_RE, JOB_TYPES, MAX_STOPS_PER_LEG, OPTION_NAME_MAX, PICKUP_TIME_RE,
  VEHICLE_NAME_MAX, SERVICE_TYPES, formatJobCodeLine, limousineJobIdDatePrefix, jobCodeOf, nextLimousineJobId,
  transferDropoffDate,
} from '@/lib/limousineTrip';
import { claimMasterCredit } from '@/server/limousineMasterCredits';
import { additionalItemsShape, limousineHeaderLines, malaysiaDestinationSchema, malaysiaRuleError, mileageRuleError, mileageShape, optionName, tripStopSchema } from '@/server/limousineJobs';

/** Pre-v2 allowlist for booking writes (was login-only). */
const BOOKING_ROLES = ['super_admin', 'branch_manager', 'cce', 'customer_service'] as const;

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const result = await pool.request().query(`
      -- DATE columns as 'YYYY-MM-DD' text: as JS Dates (local midnight, SGT)
      -- they serialize to the previous day in UTC, and the Limousine page —
      -- which reads the first 10 characters — showed and re-saved every date
      -- one day early.
      SELECT id, assetnum, customer_name, customer_code,
             CONVERT(varchar(10), start_date, 23) AS start_date,
             CONVERT(varchar(10), end_date, 23) AS end_date,
             status, daily_rate, total_amount, notes, created_at
      FROM bookings
      ORDER BY start_date DESC
    `);

    return NextResponse.json({ success: true, data: result.recordset });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load bookings' }, { status: 500 });
  }
}

const createSchema = z.object({
  // Limousine New Job books a customer, not a vehicle — assigned later.
  // bookings.assetnum is NOT NULL, so an absent plate stores as ''.
  vehicleNumber: z.string().trim().max(50).default(''),
  customerName: z.string().min(1).max(200),
  customerCode: z.string().max(50).default(''),
  // Bookings page sends a start/end range; the Limousine New Job sends a
  // single pickup date (+ time) instead — one of the two is required.
  startDate: z.string().min(1).optional(),
  endDate: z.string().min(1).optional(),
  pickupDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pickup date must be YYYY-MM-DD').optional(),
  pickupTime: z.string().regex(PICKUP_TIME_RE, 'Pickup time must be HH:MM').optional(),
  // Disposal jobs carry a dropoff date + time. Transfer jobs derive the
  // dropoff date from the pickup date and optional dropoff time.
  dropoffDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dropoff date must be YYYY-MM-DD').optional(),
  dropoffTime: z.string().regex(PICKUP_TIME_RE, 'Dropoff time must be HH:MM').optional(),
  // Limousine guest (the passenger, not the account holder). One line each —
  // they ride in the notes header, so no line breaks.
  guestName: z.string().trim().max(GUEST_NAME_MAX).regex(/^[^\r\n]*$/, 'Guest name must be one line').optional(),
  guestPhone: z.string().transform((v) => v.replace(/[\s-]/g, ''))
    .refine((v) => v === '' || GUEST_PHONE_RE.test(v), 'Guest phone must contain 7 to 20 digits').optional(),
  dailyRate: z.number().positive().optional(),
  notes: z.string().max(2000).optional(),
  // Limousine service type — Disposal or Transfer.
  serviceType: z.enum(SERVICE_TYPES).optional(),
  // Limousine New Job trip — optional (the Bookings page omits it), but
  // pickups and dropoffs travel together, 1..MAX_STOPS_PER_LEG each.
  // Limousine job type — In house (driver + vehicle) or Outsource (source).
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
  pickups: z.array(tripStopSchema).min(1).max(MAX_STOPS_PER_LEG, `At most ${MAX_STOPS_PER_LEG} pickups`).optional(),
  // Empty for a Disposal (no dropoff location); a Transfer needs at least one.
  dropoffs: z.array(tripStopSchema).max(MAX_STOPS_PER_LEG, `At most ${MAX_STOPS_PER_LEG} dropoffs`).optional(),
  // Limousine Transfer only — claim one credit of the account's Master contract.
  claimMasterCredit: z.boolean().optional(),
}).refine(
  (b) => Boolean(b.pickupDate) || Boolean(b.startDate && b.endDate),
  { message: 'Pickup date (or start and end date) is required' },
).refine(
  (b) => !b.pickupTime || Boolean(b.pickupDate),
  { message: 'Pickup time needs a pickup date' },
).refine(
  (b) => (b.pickups === undefined) === (b.dropoffs === undefined)
    && (!b.dropoffs || b.serviceType === 'DISPOSAL' || b.dropoffs.length > 0),
  { message: 'Pickup and Dropoff each need Airport/Non-airport and a detail' },
).refine(
  (b) => b.serviceType !== 'DISPOSAL' || !b.pickups || Boolean(b.dropoffDate && b.dropoffTime),
  { message: 'Disposal jobs need an end date and time' },
).refine(
  (b) => b.serviceType !== 'DISPOSAL' || !b.pickups || !b.pickupDate || !b.pickupTime || !b.dropoffDate || !b.dropoffTime
    || minutesBetween(b.pickupDate, b.pickupTime, b.dropoffDate, b.dropoffTime) > 0,
  { message: 'The end must be after the start' },
).refine(
  (b) => !b.dropoffTime || b.serviceType !== 'TRANSFER' || !b.pickups || Boolean(b.pickupDate && b.pickupTime),
  { message: 'Transfer dropoff time needs a pickup date and time' },
).refine(
  (b) => !b.claimMasterCredit || (b.serviceType === 'TRANSFER' && Boolean(b.pickups && b.pickupDate) && z.string().uuid().safeParse(b.customerCode).success),
  { message: 'Only a Transfer job for an account can claim a Limousine credit' },
).superRefine((b, ctx) => {
  const error = malaysiaRuleError(b) ?? mileageRuleError(b);
  if (error) ctx.addIssue({ code: 'custom', message: error });
});
// Job type is optional and may be partial — a limousine job is Assigned only
// once every Job type field is filled (limousineJobStatus).

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleCreate(request, 'bookings', { legacyRoles: [...BOOKING_ROLES] });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { vehicleNumber, customerName, customerCode, dailyRate, pickupDate, pickups, dropoffs, jobType, vehicleName } = parsed.data;
    // An in-house job's vehicle IS the booked asset.
    const assetnum = jobType === 'IN_HOUSE' && vehicleName ? vehicleName : vehicleNumber;
    // A pickup is a same-day job: the pickup date fills both ends of the range.
    const startDate = pickupDate ?? parsed.data.startDate!;
    // …except a Disposal, which ends on its dropoff date.
    const transferEndDate = parsed.data.serviceType === 'TRANSFER' && parsed.data.dropoffTime && pickups
      ? transferDropoffDate(pickupDate!, parsed.data.pickupTime!, parsed.data.dropoffTime)
      : null;
    const endDate = (parsed.data.serviceType === 'DISPOSAL' && parsed.data.dropoffDate)
      || transferEndDate
      || pickupDate
      || parsed.data.endDate!;
    // bookings has no time column — the pickup time and trip legs lead the notes.
    const header = limousineHeaderLines(parsed.data);
    // Compute total
    const days = Math.max(1, Math.ceil((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86_400_000));
    const totalAmount = dailyRate ? dailyRate * days : null;

    const insertBooking = (request: sql.Request, notes: string | undefined) => request
      .input('assetnum', sql.VarChar(50), assetnum)
      .input('customer_name', sql.VarChar(200), customerName)
      .input('customer_code', sql.VarChar(50), customerCode || `C${Date.now().toString().slice(-8)}`)
      .input('start_date', sql.Date, new Date(startDate))
      .input('end_date', sql.Date, new Date(endDate))
      .input('status', sql.VarChar(20), 'PENDING')
      .input('daily_rate', sql.Decimal(10, 2), dailyRate ?? null)
      .input('total_amount', sql.Decimal(10, 2), totalAmount)
      .input('notes', sql.NVarChar, notes ?? null)
      .input('created_by', sql.Int, user.userId)
      .query(`
        INSERT INTO bookings (id, assetnum, customer_name, customer_code, start_date, end_date,
                              status, daily_rate, total_amount, notes, created_at, created_by)
        OUTPUT INSERTED.id
        VALUES (NEWID(), @assetnum, @customer_name, @customer_code, @start_date, @end_date,
                @status, @daily_rate, @total_amount, @notes, GETDATE(), @created_by)
      `);

    const pool = await getPool();
    let bookingId: unknown;
    let jobCode: string | null = null;
    if (pickups && dropoffs) {
      // Limousine job IDs encode YYMMDD + the day's 001–999 sequence in radix 32.
      // The app lock serialises concurrent creates so no two get the same number.
      const datePrefix = limousineJobIdDatePrefix(new Date());
      const tx = new sql.Transaction(pool);
      await tx.begin();
      try {
        await new sql.Request(tx).query(`
          DECLARE @lock INT;
          EXEC @lock = sp_getapplock @Resource = 'limousine-job-code', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
          IF @lock < 0 THROW 50001, 'Could not reserve a job code — try again', 1;
        `);
        const issued = await new sql.Request(tx)
          .query<{ notes: string | null }>(`SELECT notes FROM bookings WHERE notes LIKE N'%Job code: ______%'`);
        jobCode = nextLimousineJobId(datePrefix, issued.recordset.flatMap((r) => jobCodeOf(r.notes) ?? []));
        const inserted = await insertBooking(new sql.Request(tx), composeBookingNotes([formatJobCodeLine(jobCode), ...header], parsed.data.notes));
        bookingId = inserted.recordset[0]?.id;
        if (parsed.data.claimMasterCredit) {
          const claimError = await claimMasterCredit(tx, customerCode, pickupDate!, String(bookingId), user.userId);
          if (claimError) {
            await tx.rollback();
            return NextResponse.json({ success: false, error: claimError }, { status: 409 });
          }
        }
        await tx.commit();
      } catch (error) {
        await tx.rollback().catch((e) => console.error('[bookings POST] rollback failed:', e));
        throw error;
      }
    } else {
      const inserted = await insertBooking(pool.request(), header.length ? composeBookingNotes(header, parsed.data.notes) : parsed.data.notes);
      bookingId = inserted.recordset[0]?.id;
    }

    logActionAudit(user, {
      action: 'CREATE', module: 'bookings', recordTable: 'bookings', recordId: String(bookingId),
      summary: `Created booking for ${assetnum || 'unassigned vehicle'} — ${customerName}${parsed.data.claimMasterCredit ? ' (claimed a Limousine credit)' : ''}`,
    }).catch((e) => console.error('[bookings POST] audit failed:', e));

    // The job code feeds the Limousine New Job's job card.
    return NextResponse.json({ success: true, data: { id: String(bookingId), jobCode } }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to create booking' }, { status: 500 });
  }
}
