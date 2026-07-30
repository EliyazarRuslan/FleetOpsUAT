import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { AuthError } from '@/lib/auth';
import { requireModuleView, requireModuleAction } from '@/server/accessControl';
import { getPool, getReadPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const TOW_READ_ROLES: Role[] = [
  'recovery_team',
  'super_admin',
  'branch_manager',
  'cce',
  'customer_service',
  'traffic_controller',
];
const TOW_WRITE_ROLES: Role[] = ['recovery_team', 'super_admin', 'branch_manager'];

function newId(): string {
  return `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
}

const createSchema = z.object({
  vendorId: z.string().trim().min(1).max(100),
  destination: z.string().trim().max(255).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireModuleView(request, 'recoveries', { legacyRoles: TOW_READ_ROLES });

    const { id } = await params;
    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('breakdown_id', sql.NVarChar(100), id)
      .query(`
        SELECT td.id, td.breakdown_id, td.vendor_id, td.requested_at, td.arrived_at,
               td.completed_at, td.status, td.cost_amount, td.destination,
               td.requested_by_user_id, td.notes,
               v.name AS vendor_name, v.phone AS vendor_phone
        FROM fc_tow_dispatches td
        LEFT JOIN fc_tow_vendors v ON v.id = td.vendor_id
        WHERE td.breakdown_id = @breakdown_id
        ORDER BY td.requested_at DESC
      `);

    return NextResponse.json({ success: true, data: result.recordset });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[tow-dispatches]', error);
    return NextResponse.json({ success: false, error: 'Failed to load tow dispatches' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'recoveries', 'tow-dispatch', { legacyRoles: TOW_WRITE_ROLES });

    const { id: breakdownId } = await params;
    const body = await request.json().catch(() => null);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const pool = await getPool();

    const breakdown = await pool
      .request()
      .input('id', sql.NVarChar(100), breakdownId)
      .query(`
        SELECT id, status, tow_required, tow_vendor
        FROM breakdown_cases
        WHERE id = @id
      `);
    if (breakdown.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Breakdown not found' }, { status: 404 });
    }
    const bd = breakdown.recordset[0] as {
      status: string;
      tow_required: boolean | number | null;
      tow_vendor: string | null;
    };
    if (bd.status === 'RESOLVED') {
      return NextResponse.json(
        { success: false, error: 'Cannot dispatch tow for a resolved breakdown' },
        { status: 400 },
      );
    }

    const active = await pool
      .request()
      .input('breakdown_id', sql.NVarChar(100), breakdownId)
      .query(`
        SELECT TOP 1 id FROM fc_tow_dispatches
        WHERE breakdown_id = @breakdown_id
          AND status IN ('REQUESTED', 'DISPATCHED', 'ARRIVED')
      `);
    if (active.recordset.length > 0) {
      return NextResponse.json(
        { success: false, error: 'Active tow dispatch already exists' },
        { status: 409 },
      );
    }

    const vendor = await pool
      .request()
      .input('vendor_id', sql.NVarChar(100), parsed.data.vendorId)
      .query('SELECT id, name, active FROM fc_tow_vendors WHERE id = @vendor_id');
    if (vendor.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Vendor not found' }, { status: 404 });
    }
    const vRow = vendor.recordset[0] as { id: string; name: string; active: boolean | number };
    const vendorActive = vRow.active === true || vRow.active === 1;
    if (!vendorActive) {
      return NextResponse.json({ success: false, error: 'Vendor is inactive' }, { status: 400 });
    }

    const dispatchId = newId();
    await pool
      .request()
      .input('id', sql.NVarChar(100), dispatchId)
      .input('breakdown_id', sql.NVarChar(100), breakdownId)
      .input('vendor_id', sql.NVarChar(100), vRow.id)
      .input('status', sql.NVarChar(32), 'REQUESTED')
      .input('destination', sql.NVarChar(255), parsed.data.destination ?? null)
      .input('notes', sql.NVarChar(1000), parsed.data.notes ?? null)
      .input('requested_by_user_id', sql.Int, user.userId)
      .query(`
        INSERT INTO fc_tow_dispatches
          (id, breakdown_id, vendor_id, requested_at, status, destination, notes, requested_by_user_id)
        VALUES
          (@id, @breakdown_id, @vendor_id, GETDATE(), @status, @destination, @notes, @requested_by_user_id)
      `);

    // Mirror onto breakdown_cases: mark tow required, backfill tow_vendor when blank.
    const setVendor = !bd.tow_vendor;
    await pool
      .request()
      .input('id', sql.NVarChar(100), breakdownId)
      .input('vendor_name', sql.NVarChar(255), vRow.name)
      .query(`
        UPDATE breakdown_cases
        SET tow_required = 1,
            ${setVendor ? 'tow_vendor = @vendor_name,' : ''}
            updated_at = GETDATE()
        WHERE id = @id
      `);

    logActionAudit(user, {
      action: 'CREATE', module: 'recoveries', recordTable: 'fc_tow_dispatches', recordId: dispatchId,
      summary: `Tow dispatched via ${vRow.name}${parsed.data.destination ? ` to ${parsed.data.destination}` : ''} for breakdown ${breakdownId}`,
    }).catch((e) => console.error('[tow-dispatch POST] audit failed:', e));

    return NextResponse.json(
      { success: true, data: { id: dispatchId, breakdownId, vendorId: vRow.id, status: 'REQUESTED' } },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[tow-dispatches]', error);
    return NextResponse.json({ success: false, error: 'Failed to create tow dispatch' }, { status: 500 });
  }
}
