import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleCreate } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const READ_ROLES: Role[] = [
  'cce',
  'customer_service',
  'finance',
  'super_admin',
  'branch_manager',
  'traffic_controller',
];
const CRUD_ROLES: Role[] = [
  'cce',
  'customer_service',
  'finance',
  'super_admin',
  'branch_manager',
];

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleView(request, 'customer-charges', { legacyRoles: READ_ROLES });
    const { id } = await params;

    const pool = await getReadPool();
    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT id, charge_ref, source_type, breakdown_id, job_id, quotation_id,
               customer_code, customer_name, vehicle_id, category, amount, tax_amount,
               status, description, created_by_user_id, approved_by_user_id,
               sent_at, paid_at, created_at, updated_at
        FROM fc_customer_charges WHERE id = @id
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: result.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-charges GET id]', error);
    return NextResponse.json({ success: false, error: 'Failed to load customer charge' }, { status: 500 });
  }
}

const patchSchema = z.object({
  amount: z.number().nonnegative().optional(),
  taxAmount: z.number().nonnegative().optional(),
  category: z.string().min(1).max(50).optional(),
  description: z.string().max(1000).optional(),
  customerName: z.string().min(1).max(255).optional(),
  vehicleId: z.string().max(100).optional(),
});

const CC_AUDIT_FIELDS: Record<string, string> = {
  amount: 'Amount', taxAmount: 'Tax Amount', category: 'Category',
  description: 'Description', customerName: 'Customer Name', vehicleId: 'Vehicle ID',
};

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    // Record write (amount lives here) — gated on module create, not view.
    const user = await requireModuleCreate(request, 'customer-charges', { legacyRoles: CRUD_ROLES });
    const { id } = await params;

    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });

    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const data = parsed.data;

    const pool = await getPool();
    const existing = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT status FROM fc_customer_charges WHERE id = @id');

    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    if (existing.recordset[0].status !== 'DRAFT') {
      return NextResponse.json(
        { success: false, error: 'Only DRAFT charges may be edited' },
        { status: 400 },
      );
    }

    const setClauses: string[] = [];
    const req = pool.request();
    req.input('id', sql.NVarChar(100), id);

    if (data.amount !== undefined) {
      setClauses.push('amount = @amount');
      req.input('amount', sql.Decimal(12, 2), data.amount);
    }
    if (data.taxAmount !== undefined) {
      setClauses.push('tax_amount = @tax_amount');
      req.input('tax_amount', sql.Decimal(12, 2), data.taxAmount);
    }
    if (data.category !== undefined) {
      setClauses.push('category = @category');
      req.input('category', sql.NVarChar(50), data.category);
    }
    if (data.description !== undefined) {
      setClauses.push('description = @description');
      req.input('description', sql.NVarChar(1000), data.description);
    }
    if (data.customerName !== undefined) {
      setClauses.push('customer_name = @customer_name');
      req.input('customer_name', sql.NVarChar(255), data.customerName);
    }
    if (data.vehicleId !== undefined) {
      setClauses.push('vehicle_id = @vehicle_id');
      req.input('vehicle_id', sql.NVarChar(100), data.vehicleId);
    }

    if (setClauses.length === 0) {
      return NextResponse.json({ success: false, error: 'No editable fields supplied' }, { status: 400 });
    }
    setClauses.push('updated_at = GETDATE()');

    await req.query(`UPDATE fc_customer_charges SET ${setClauses.join(', ')} WHERE id = @id`);

    const patchFields = Object.fromEntries(
      Object.entries(data).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]),
    );
    logPatchAudit(user, 'customer-charges', 'fc_customer_charges', id, patchFields, CC_AUDIT_FIELDS)
      .catch((e) => console.error('[customer-charges PATCH] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[customer-charges PATCH]', error);
    return NextResponse.json({ success: false, error: 'Failed to update customer charge' }, { status: 500 });
  }
}
