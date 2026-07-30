import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleCreate } from '@/server/accessControl';
import { getPool, getReadPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';

const CCE_SIDE_ROLES = ['cce', 'customer_service', 'super_admin', 'branch_manager'] as const;
const CCE_CREATE_ROLES = ['cce', 'customer_service', 'super_admin'] as const;

const CLASSIFICATIONS = ['RECOVERY', 'NON_RECOVERY', 'OPEN_RENTAL', 'SELF_COLLECT'] as const;
const URGENCIES = ['URGENT', 'NON_URGENT', 'APPOINTMENT'] as const;
const CHANNELS = ['CALL', 'SMS', 'EMAIL', 'WHATSAPP'] as const;

const listQuerySchema = z.object({
  status: z.string().max(32).optional(),
  cce: z.string().max(32).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const createSchema = z.object({
  customerCode: z.string().max(50).optional().nullable(),
  customerName: z.string().max(255).optional().nullable(),
  customerPhone: z.string().max(50).optional().nullable(),
  vehicleId: z.string().max(100).optional().nullable(),
  vehicleNumber: z.string().max(50).optional().nullable(),
  channel: z.enum(CHANNELS).optional().nullable(),
  summary: z.string().max(1000).optional().nullable(),
  classification: z.enum(CLASSIFICATIONS).optional().nullable(),
  urgency: z.enum(URGENCIES).optional().nullable(),
});

export async function GET(request: NextRequest) {
  try {
    const user = await requireModuleView(request, 'call-intakes', { legacyRoles: [...CCE_SIDE_ROLES] });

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
      filters.push('i.status = @status');
      dataReq.input('status', sql.NVarChar(32), status);
      countReq.input('status', sql.NVarChar(32), status);
    }
    if (cce) {
      const cceUserId = cce === 'me' ? user.userId : Number.parseInt(cce, 10);
      if (!Number.isFinite(cceUserId)) {
        return NextResponse.json({ success: false, error: 'Invalid cce filter' }, { status: 400 });
      }
      filters.push('i.cce_user_id = @cceUserId');
      dataReq.input('cceUserId', sql.Int, cceUserId);
      countReq.input('cceUserId', sql.Int, cceUserId);
    }
    if (from) {
      filters.push('i.received_at >= @from');
      dataReq.input('from', sql.DateTime2, new Date(from));
      countReq.input('from', sql.DateTime2, new Date(from));
    }
    if (to) {
      filters.push('i.received_at < @to');
      dataReq.input('to', sql.DateTime2, new Date(to));
      countReq.input('to', sql.DateTime2, new Date(to));
    }

    const where = filters.join(' AND ');
    const offset = (page - 1) * limit;
    dataReq.input('offset', sql.Int, offset).input('limit', sql.Int, limit);

    const [dataRes, countRes] = await Promise.all([
      dataReq.query(`
        SELECT i.id, i.received_at, i.cce_user_id, i.customer_code, i.customer_name, i.customer_phone,
               i.vehicle_id, i.channel, i.classification, i.urgency, i.summary,
               i.outcome_job_id, i.outcome_breakdown_id,
               i.status, i.closed_at, i.created_at, i.updated_at,
               v.vehicle_number AS vehicle_number
        FROM fc_call_intakes i
        LEFT JOIN vehicles v ON v.id = i.vehicle_id
        WHERE ${where}
        ORDER BY i.received_at DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `),
      countReq.query(`SELECT COUNT(*) AS total FROM fc_call_intakes i WHERE ${where}`),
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
    const user = await requireModuleCreate(request, 'call-intakes', { legacyRoles: [...CCE_CREATE_ROLES] });

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const data = parsed.data;

    const id = randomUUID();
    const pool = await getPool();

    // Resolve a supplied plate number to the vehicles.id used downstream
    // (route-to-downstream RECOVERY inserts breakdown_cases.vehicle_id).
    let vehicleId = data.vehicleId ?? null;
    if (!vehicleId && data.vehicleNumber) {
      const vehicleRes = await pool.request()
        .input('vn', sql.VarChar(50), data.vehicleNumber.trim())
        .query(`SELECT id FROM vehicles WHERE vehicle_number = @vn`);
      vehicleId = (vehicleRes.recordset[0]?.id as string | undefined) ?? null;
      if (!vehicleId) {
        return NextResponse.json(
          { success: false, error: `Vehicle ${data.vehicleNumber.trim()} not found` },
          { status: 400 },
        );
      }
    }

    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .input('cceUserId', sql.Int, user.userId)
      .input('customerCode', sql.NVarChar(50), data.customerCode ?? null)
      .input('customerName', sql.NVarChar(255), data.customerName ?? null)
      .input('customerPhone', sql.NVarChar(50), data.customerPhone ?? null)
      .input('vehicleId', sql.NVarChar(100), vehicleId)
      .input('channel', sql.NVarChar(20), data.channel ?? null)
      .input('classification', sql.NVarChar(32), data.classification ?? null)
      .input('urgency', sql.NVarChar(32), data.urgency ?? null)
      .input('summary', sql.NVarChar(1000), data.summary ?? null)
      .query(`
        INSERT INTO fc_call_intakes (
          id, received_at, cce_user_id, customer_code, customer_name, customer_phone,
          vehicle_id, channel, classification, urgency, summary, status, created_at, updated_at
        )
        OUTPUT INSERTED.*
        VALUES (
          @id, GETDATE(), @cceUserId, @customerCode, @customerName, @customerPhone,
          @vehicleId, @channel, @classification, @urgency, @summary, 'OPEN', GETDATE(), GETDATE()
        )
      `);

    logActionAudit(user, {
      action: 'CREATE', module: 'call-intakes', recordTable: 'fc_call_intakes', recordId: id,
      summary: `Logged call intake${data.vehicleNumber ? ` for ${data.vehicleNumber}` : ''}${data.customerName ? ` (${data.customerName})` : ''}`,
    }).catch((e) => console.error('[call-intakes POST] audit failed:', e));

    return NextResponse.json({ success: true, data: result.recordset[0] }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[call-intakes] POST error', error);
    return NextResponse.json({ success: false, error: 'Failed to create call intake' }, { status: 500 });
  }
}
