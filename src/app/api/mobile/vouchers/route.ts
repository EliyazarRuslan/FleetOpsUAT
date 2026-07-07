import { NextRequest, NextResponse } from 'next/server';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * GET /api/mobile/vouchers
 *
 * Query params: type, status, limit (default 50, max 200).
 * Returns camelCase DTOs ordered by issued_at DESC.
 */

interface VoucherDto {
  id: string;
  ref: string;
  type: string;
  status: string;
  breakdownId: string | null;
  customerCode: string | null;
  customerName: string | null;
  vehicleId: string | null;
  vehicleNumber: string | null;
  amount: number | null;
  validUntil: string | null;
  issuedAt: string;
  sentAt: string | null;
  redeemedAt: string | null;
  notes: string | null;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

export async function GET(request: NextRequest) {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type');
    const status = searchParams.get('status');
    const limit = Math.min(
      200,
      Math.max(1, parseInt(searchParams.get('limit') || '50', 10) || 50),
    );

    const conditions: string[] = ['1 = 1'];
    const pool = await getReadPool();
    const req = pool.request();
    if (type) {
      conditions.push('v.type = @type');
      req.input('type', sql.NVarChar(32), type);
    }
    if (status) {
      conditions.push('v.status = @status');
      req.input('status', sql.NVarChar(32), status);
    }
    req.input('limit', sql.Int, limit);

    const result = await req.query(`
      SELECT TOP (@limit)
        v.id, v.voucher_ref, v.type, v.status, v.breakdown_id, v.customer_code,
        v.customer_name, v.vehicle_id, v.amount, v.valid_until, v.issued_at,
        v.sent_at, v.redeemed_at, v.notes, veh.vehicle_number
      FROM fc_vouchers v
      LEFT JOIN vehicles veh ON veh.id = v.vehicle_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY v.issued_at DESC
    `);

    const data: VoucherDto[] = result.recordset.map((r) => ({
      id: r.id,
      ref: r.voucher_ref,
      type: r.type,
      status: r.status,
      breakdownId: r.breakdown_id ?? null,
      customerCode: r.customer_code ?? null,
      customerName: r.customer_name ?? null,
      vehicleId: r.vehicle_id ?? null,
      vehicleNumber: r.vehicle_number ?? null,
      amount: r.amount == null ? null : Number(r.amount),
      validUntil: toIso(r.valid_until),
      issuedAt: toIso(r.issued_at) ?? new Date().toISOString(),
      sentAt: toIso(r.sent_at),
      redeemedAt: toIso(r.redeemed_at),
      notes: r.notes ?? null,
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[mobile/vouchers]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load vouchers' },
      { status: 500 },
    );
  }
}
