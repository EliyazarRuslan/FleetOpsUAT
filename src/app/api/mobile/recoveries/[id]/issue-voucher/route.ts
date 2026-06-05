import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { db } from '@/server/db';
import { getPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * POST /api/mobile/recoveries/[id]/issue-voucher
 *
 * Issues a RECOVERY voucher tied to the given breakdown. voucher_ref is
 * V-YYYYMMDD-NNNN with NNNN = (today_count + 1) zero-padded; retries once on
 * UNIQUE collision (parallel issuers racing).
 */

const issueSchema = z.object({
  amount: z.number().nonnegative().optional(),
  customerName: z.string().max(255).optional(),
  customerCode: z.string().max(50).optional(),
  vehicleId: z.string().max(100).optional(),
  validUntil: z.string().datetime().optional(),
  notes: z.string().max(1000).optional(),
});

function newId(): string {
  return `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
}

function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

function startOfTodayIso(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function isUniqueViolation(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /UNIQUE|duplicate key|2627|2601/i.test(msg);
}

function toIso(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toDto(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    ref: String(row.voucher_ref),
    type: String(row.type),
    status: String(row.status),
    breakdownId: (row.breakdown_id as string | null) ?? null,
    customerCode: (row.customer_code as string | null) ?? null,
    customerName: (row.customer_name as string | null) ?? null,
    vehicleId: (row.vehicle_id as string | null) ?? null,
    amount: row.amount == null ? null : Number(row.amount),
    validUntil: toIso(row.valid_until as Date | null),
    issuedAt: toIso(row.issued_at as Date) ?? new Date().toISOString(),
    sentAt: toIso(row.sent_at as Date | null),
    redeemedAt: toIso(row.redeemed_at as Date | null),
    notes: (row.notes as string | null) ?? null,
  };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const { id: breakdownId } = await params;

    const body = await request.json().catch(() => null);
    const parsed = issueSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    const webUser = await db.user.findUnique({
      where: { email: mobileUser.email },
      select: { id: true },
    });
    if (!webUser) {
      return NextResponse.json(
        { success: false, error: 'No web user mapping — contact admin.' },
        { status: 400 },
      );
    }

    const pool = await getPool();
    const bd = await pool
      .request()
      .input('id', sql.NVarChar(100), breakdownId)
      .query(`
        SELECT id, customer_name, vehicle_id
        FROM breakdown_cases
        WHERE id = @id
      `);
    if (bd.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Breakdown not found' },
        { status: 404 },
      );
    }
    const bdRow = bd.recordset[0] as {
      customer_name: string | null;
      vehicle_id: string | null;
    };

    const input = parsed.data;
    const customerName = input.customerName ?? bdRow.customer_name ?? null;
    const customerCode = input.customerCode ?? null;
    const vehicleId = input.vehicleId ?? bdRow.vehicle_id ?? null;

    async function nextRef(): Promise<string> {
      const countResult = await pool
        .request()
        .input('startOfDay', sql.DateTime2, startOfTodayIso())
        .query(
          'SELECT COUNT(*) AS c FROM fc_vouchers WHERE issued_at >= @startOfDay',
        );
      const seq = (countResult.recordset[0]?.c ?? 0) + 1;
      return `V-${todayYmd()}-${String(seq).padStart(4, '0')}`;
    }

    async function insertOnce(voucherRef: string): Promise<Record<string, unknown>> {
      const id = newId();
      const result = await pool
        .request()
        .input('id', sql.NVarChar(100), id)
        .input('voucher_ref', sql.NVarChar(50), voucherRef)
        .input('type', sql.NVarChar(32), 'RECOVERY')
        .input('status', sql.NVarChar(32), 'ISSUED')
        .input('breakdown_id', sql.NVarChar(100), breakdownId)
        .input('customer_code', sql.NVarChar(50), customerCode)
        .input('customer_name', sql.NVarChar(255), customerName)
        .input('vehicle_id', sql.NVarChar(100), vehicleId)
        .input('amount', sql.Decimal(12, 2), input.amount ?? null)
        .input('valid_until', sql.DateTime2, input.validUntil ?? null)
        .input('issued_by_user_id', sql.Int, webUser!.id)
        .input('notes', sql.NVarChar(1000), input.notes ?? null)
        .query(`
          INSERT INTO fc_vouchers (
            id, voucher_ref, type, status, breakdown_id, customer_code,
            customer_name, vehicle_id, amount, valid_until, issued_by_user_id,
            issued_at, notes, created_at, updated_at
          )
          OUTPUT INSERTED.*
          VALUES (
            @id, @voucher_ref, @type, @status, @breakdown_id, @customer_code,
            @customer_name, @vehicle_id, @amount, @valid_until, @issued_by_user_id,
            GETDATE(), @notes, GETDATE(), GETDATE()
          )
        `);
      return result.recordset[0] as Record<string, unknown>;
    }

    let row: Record<string, unknown>;
    try {
      row = await insertOnce(await nextRef());
    } catch (err) {
      if (isUniqueViolation(err)) {
        row = await insertOnce(await nextRef());
      } else {
        throw err;
      }
    }

    return NextResponse.json(
      { success: true, data: toDto(row) },
      { status: 201 },
    );
  } catch (error) {
    console.error('[mobile/recoveries/issue-voucher]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to issue voucher' },
      { status: 500 },
    );
  }
}
