import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireRole, getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';

const CCE_SIDE_ROLES = ['cce', 'customer_service', 'super_admin', 'branch_manager'] as const;
const CCE_CREATE_ROLES = ['cce', 'customer_service', 'super_admin'] as const;

const CLASSIFICATIONS = ['RECOVERY', 'NON_RECOVERY', 'OPEN_RENTAL', 'SELF_COLLECT'] as const;
const URGENCIES = ['URGENT', 'NON_URGENT'] as const;

const listQuerySchema = z.object({
  status: z.string().max(32).optional(),
  cce: z.string().max(32).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const createSchema = z.object({
  customerCode: z.string().max(50).optional().nullable(),
  customerName: z.string().max(255).optional().nullable(),
  customerPhone: z.string().max(50).optional().nullable(),
  vehicleId: z.string().max(100).optional().nullable(),
  summary: z.string().max(1000).optional().nullable(),
  classification: z.enum(CLASSIFICATIONS).optional().nullable(),
  urgency: z.enum(URGENCIES).optional().nullable(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await requireRole(request, [...CCE_SIDE_ROLES]);

    const url = new URL(request.url);
    const parsed = listQuerySchema.safeParse(Object.fromEntries(url.searchParams));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const { status, cce, from, to, page, limit } = parsed.data;

    const filters: string[] = ['1=1'];
    const pool = await getReadPool();
    const dataReq = pool.request();
    const countReq = pool.request();

    if (status) {
      filters.push('status = @status');
      dataReq.input('status', sql.NVarChar(32), status);
      countReq.input('status', sql.NVarChar(32), status);
    }
    if (cce) {
      const cceUserId = cce === 'me' ? user.userId : Number.parseInt(cce, 10);
      if (!Number.isFinite(cceUserId)) {
        return NextResponse.json({ success: false, error: 'Invalid cce filter' }, { status: 400 });
      }
      filters.push('cce_user_id = @cceUserId');
      dataReq.input('cceUserId', sql.Int, cceUserId);
      countReq.input('cceUserId', sql.Int, cceUserId);
    }
    if (from) {
      filters.push('received_at >= @from');
      dataReq.input('from', sql.DateTime2, new Date(from));
      countReq.input('from', sql.DateTime2, new Date(from));
    }
    if (to) {
      filters.push('received_at < @to');
      dataReq.input('to', sql.DateTime2, new Date(to));
      countReq.input('to', sql.DateTime2, new Date(to));
    }

    const where = filters.join(' AND ');
    const offset = (page - 1) * limit;
    dataReq.input('offset', sql.Int, offset).input('limit', sql.Int, limit);

    const [dataRes, countRes] = await Promise.all([
      dataReq.query(`
        SELECT id, received_at, cce_user_id, customer_code, customer_name, customer_phone,
               vehicle_id, classification, urgency, summary, outcome_job_id, outcome_breakdown_id,
               status, closed_at, created_at, updated_at
        FROM fc_call_intakes
        WHERE ${where}
        ORDER BY received_at DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `),
      countReq.query(`SELECT COUNT(*) AS total FROM fc_call_intakes WHERE ${where}`),
    ]);

    const total = (countRes.recordset[0]?.total as number) ?? 0;
    return NextResponse.json({
      success: true,
      data: dataRes.recordset,
      meta: { total, page, limit },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[call-intakes] GET error', error);
    return NextResponse.json({ success: false, error: 'Failed to load call intakes' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, [...CCE_CREATE_ROLES]);

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const data = parsed.data;

    const id = randomUUID();
    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('cceUserId', sql.Int, user.userId)
      .input('customerCode', sql.NVarChar(50), data.customerCode ?? null)
      .input('customerName', sql.NVarChar(255), data.customerName ?? null)
      .input('customerPhone', sql.NVarChar(50), data.customerPhone ?? null)
      .input('vehicleId', sql.NVarChar(100), data.vehicleId ?? null)
      .input('classification', sql.NVarChar(32), data.classification ?? null)
      .input('urgency', sql.NVarChar(32), data.urgency ?? null)
      .input('summary', sql.NVarChar(1000), data.summary ?? null)
      .query(`
        INSERT INTO fc_call_intakes (
          id, received_at, cce_user_id, customer_code, customer_name, customer_phone,
          vehicle_id, classification, urgency, summary, status, created_at, updated_at
        )
        OUTPUT INSERTED.*
        VALUES (
          @id, GETDATE(), @cceUserId, @customerCode, @customerName, @customerPhone,
          @vehicleId, @classification, @urgency, @summary, 'OPEN', GETDATE(), GETDATE()
        )
      `);

    return NextResponse.json({ success: true, data: result.recordset[0] }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[call-intakes] POST error', error);
    return NextResponse.json({ success: false, error: 'Failed to create call intake' }, { status: 500 });
  }
}
