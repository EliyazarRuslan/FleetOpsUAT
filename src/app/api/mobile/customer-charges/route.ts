import { NextRequest, NextResponse } from 'next/server';
import { getReadPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * GET /api/mobile/customer-charges
 *
 * Query: status, customerCode, limit (default 50, max 200). Returns camelCase
 * DTOs ordered by created_at DESC.
 */

interface CustomerChargeDto {
  id: string;
  ref: string;
  sourceType: string;
  breakdownId: string | null;
  jobId: string | null;
  quotationId: number | null;
  customerCode: string;
  customerName: string;
  vehicleId: string | null;
  category: string;
  amount: number;
  taxAmount: number | null;
  status: string;
  description: string | null;
  createdAt: string;
  sentAt: string | null;
  paidAt: string | null;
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
    const status = searchParams.get('status');
    const customerCode = searchParams.get('customerCode');
    const limit = Math.min(
      200,
      Math.max(1, parseInt(searchParams.get('limit') || '50', 10) || 50),
    );

    const conditions: string[] = ['1 = 1'];
    const pool = await getReadPool();
    const req = pool.request();
    if (status) {
      conditions.push('status = @status');
      req.input('status', sql.NVarChar(32), status);
    }
    if (customerCode) {
      conditions.push('customer_code = @customerCode');
      req.input('customerCode', sql.NVarChar(50), customerCode);
    }
    req.input('limit', sql.Int, limit);

    const result = await req.query(`
      SELECT TOP (@limit)
        id, charge_ref, source_type, breakdown_id, job_id, quotation_id,
        customer_code, customer_name, vehicle_id, category, amount, tax_amount,
        status, description, created_at, sent_at, paid_at
      FROM fc_customer_charges
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC
    `);

    const data: CustomerChargeDto[] = result.recordset.map((r) => ({
      id: r.id,
      ref: r.charge_ref,
      sourceType: r.source_type,
      breakdownId: r.breakdown_id ?? null,
      jobId: r.job_id ?? null,
      quotationId: r.quotation_id == null ? null : Number(r.quotation_id),
      customerCode: r.customer_code,
      customerName: r.customer_name,
      vehicleId: r.vehicle_id ?? null,
      category: r.category,
      amount: Number(r.amount),
      taxAmount: r.tax_amount == null ? null : Number(r.tax_amount),
      status: r.status,
      description: r.description ?? null,
      createdAt: toIso(r.created_at) ?? new Date().toISOString(),
      sentAt: toIso(r.sent_at),
      paidAt: toIso(r.paid_at),
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[mobile/customer-charges]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load customer charges' },
      { status: 500 },
    );
  }
}
