import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleCreate } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import { z } from 'zod';

/** Pre-v2 allowlist for booking writes (was login-only). */
const BOOKING_ROLES = ['super_admin', 'branch_manager', 'cce', 'customer_service'] as const;

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT id, assetnum, customer_name, customer_code, start_date, end_date,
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
  vehicleNumber: z.string().min(1).max(50),
  customerName: z.string().min(1).max(200),
  customerCode: z.string().max(50).default(''),
  startDate: z.string().min(1),
  endDate: z.string().min(1),
  dailyRate: z.number().positive().optional(),
  notes: z.string().max(2000).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleCreate(request, 'bookings', { legacyRoles: [...BOOKING_ROLES] });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const { vehicleNumber, customerName, customerCode, startDate, endDate, dailyRate, notes } = parsed.data;

    // Compute total
    const days = Math.max(1, Math.ceil((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86_400_000));
    const totalAmount = dailyRate ? dailyRate * days : null;

    const pool = await getPool();
    const inserted = await pool.request()
      .input('assetnum', sql.VarChar(50), vehicleNumber)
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

    const bookingId = inserted.recordset[0]?.id;

    logActionAudit(user, {
      action: 'CREATE', module: 'bookings', recordTable: 'bookings', recordId: String(bookingId),
      summary: `Created booking for ${vehicleNumber} — ${customerName}`,
    }).catch((e) => console.error('[bookings POST] audit failed:', e));

    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Failed to create booking' }, { status: 500 });
  }
}
