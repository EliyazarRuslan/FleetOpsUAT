import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { rolesOf } from '@/types/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';

const CCE_SIDE_ROLES = ['cce', 'customer_service', 'super_admin', 'branch_manager'] as const;
const ELEVATED_ROLES = ['super_admin', 'branch_manager'] as const;
const CLASSIFICATIONS = ['RECOVERY', 'NON_RECOVERY', 'OPEN_RENTAL', 'SELF_COLLECT'] as const;
const URGENCIES = ['URGENT', 'NON_URGENT', 'APPOINTMENT'] as const;
const CHANNELS = ['CALL', 'SMS', 'EMAIL', 'WHATSAPP'] as const;

const CI_AUDIT_FIELDS: Record<string, string> = {
  customerCode: 'Customer Code', customerName: 'Customer Name', customerPhone: 'Customer Phone',
  vehicleId: 'Vehicle', channel: 'Channel', summary: 'Summary',
  classification: 'Classification', urgency: 'Urgency',
};

const updateSchema = z.object({
  customerCode: z.string().max(50).nullable().optional(),
  customerName: z.string().max(255).nullable().optional(),
  customerPhone: z.string().max(50).nullable().optional(),
  vehicleId: z.string().max(100).nullable().optional(),
  channel: z.enum(CHANNELS).nullable().optional(),
  summary: z.string().max(1000).nullable().optional(),
  classification: z.enum(CLASSIFICATIONS).nullable().optional(),
  urgency: z.enum(URGENCIES).nullable().optional(),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleView(request, 'call-intakes', { legacyRoles: [...CCE_SIDE_ROLES] });
    const { id } = await params;

    const pool = await getReadPool();
    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT i.*,
          u.full_name AS cce_full_name,
          u.email     AS cce_email,
          v.vehicle_number AS vehicle_number
        FROM fc_call_intakes i
        LEFT JOIN users u    ON u.id = i.cce_user_id
        LEFT JOIN vehicles v ON v.id = i.vehicle_id
        WHERE i.id = @id
      `);

    const row = result.recordset[0];
    if (!row) {
      return NextResponse.json({ success: false, error: 'Call intake not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: row });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[call-intakes] GET[id] error', error);
    return NextResponse.json({ success: false, error: 'Failed to load call intake' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleView(request, 'call-intakes', { legacyRoles: [...CCE_SIDE_ROLES] });

    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const data = parsed.data;

    const pool = await getPool();
    const existingRes = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`SELECT id, status, cce_user_id FROM fc_call_intakes WHERE id = @id`);
    const existing = existingRes.recordset[0];
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Call intake not found' }, { status: 404 });
    }
    if (existing.status !== 'OPEN') {
      return NextResponse.json({ success: false, error: 'Cannot edit a non-OPEN intake' }, { status: 400 });
    }

    const isOwner = existing.cce_user_id === user.userId;
    const isOverride = rolesOf(user).some((r) => (ELEVATED_ROLES as readonly string[]).includes(r));
    if (!isOwner && !isOverride) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const setClauses: string[] = [];
    const req = pool.request().input('id', sql.NVarChar(100), id);

    if (data.customerCode !== undefined) {
      setClauses.push('customer_code = @customerCode');
      req.input('customerCode', sql.NVarChar(50), data.customerCode);
    }
    if (data.customerName !== undefined) {
      setClauses.push('customer_name = @customerName');
      req.input('customerName', sql.NVarChar(255), data.customerName);
    }
    if (data.customerPhone !== undefined) {
      setClauses.push('customer_phone = @customerPhone');
      req.input('customerPhone', sql.NVarChar(50), data.customerPhone);
    }
    if (data.vehicleId !== undefined) {
      setClauses.push('vehicle_id = @vehicleId');
      req.input('vehicleId', sql.NVarChar(100), data.vehicleId);
    }
    if (data.channel !== undefined) {
      setClauses.push('channel = @channel');
      req.input('channel', sql.NVarChar(20), data.channel);
    }
    if (data.summary !== undefined) {
      setClauses.push('summary = @summary');
      req.input('summary', sql.NVarChar(1000), data.summary);
    }
    if (data.classification !== undefined) {
      setClauses.push('classification = @classification');
      req.input('classification', sql.NVarChar(32), data.classification);
    }
    if (data.urgency !== undefined) {
      setClauses.push('urgency = @urgency');
      req.input('urgency', sql.NVarChar(32), data.urgency);
    }

    if (setClauses.length === 0) {
      return NextResponse.json({ success: false, error: 'No mutable fields supplied' }, { status: 400 });
    }

    setClauses.push('updated_at = GETDATE()');
    const result = await req.query(`
      UPDATE fc_call_intakes
      SET ${setClauses.join(', ')}
      OUTPUT INSERTED.*
      WHERE id = @id
    `);

    const auditFields: Record<string, string> = {};
    (Object.keys(data) as (keyof typeof data)[]).forEach((key) => {
      if (data[key] !== undefined && key in CI_AUDIT_FIELDS) auditFields[key] = String(data[key] ?? '');
    });
    logPatchAudit(user, 'call-intakes', 'fc_call_intakes', id, auditFields, CI_AUDIT_FIELDS)
      .catch((e) => console.error('[call-intakes PATCH] audit failed:', e));

    return NextResponse.json({ success: true, data: result.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[call-intakes] PATCH error', error);
    return NextResponse.json({ success: false, error: 'Failed to update call intake' }, { status: 500 });
  }
}
