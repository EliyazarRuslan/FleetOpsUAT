import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { db } from '@/server/db';
import { getPool, sql } from '@/lib/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * POST /api/mobile/recoveries/[id]/tow-dispatch
 *
 * Mobile shim around fc_tow_dispatches. Mirrors the web route at
 * /api/breakdowns/[id]/tow-dispatch but resolves the requester via the
 * mobile-user → web-user email mapping (fc_tow_dispatches.requested_by_user_id
 * is FK to users.id which is an int).
 */

const createSchema = z.object({
  vendorId: z.string().trim().min(1).max(100),
  destination: z.string().trim().max(255).optional(),
  notes: z.string().trim().max(1000).optional(),
});

function newId(): string {
  return `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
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
    const parsed = createSchema.safeParse(body);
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

    const breakdown = await pool
      .request()
      .input('id', sql.NVarChar(100), breakdownId)
      .query(`
        SELECT id, status, tow_required, tow_vendor
        FROM breakdown_cases
        WHERE id = @id
      `);
    if (breakdown.recordset.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Breakdown not found' },
        { status: 404 },
      );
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
      return NextResponse.json(
        { success: false, error: 'Vendor not found' },
        { status: 404 },
      );
    }
    const vRow = vendor.recordset[0] as {
      id: string;
      name: string;
      active: boolean | number;
    };
    const vendorActive = vRow.active === true || vRow.active === 1;
    if (!vendorActive) {
      return NextResponse.json(
        { success: false, error: 'Vendor is inactive' },
        { status: 400 },
      );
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
      .input('requested_by_user_id', sql.Int, webUser.id)
      .query(`
        INSERT INTO fc_tow_dispatches
          (id, breakdown_id, vendor_id, requested_at, status, destination, notes, requested_by_user_id)
        VALUES
          (@id, @breakdown_id, @vendor_id, GETDATE(), @status, @destination, @notes, @requested_by_user_id)
      `);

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

    return NextResponse.json(
      {
        success: true,
        data: {
          id: dispatchId,
          breakdownId,
          vendorId: vRow.id,
          vendorName: vRow.name,
          status: 'REQUESTED',
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('[mobile/recoveries/tow-dispatch]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create tow dispatch' },
      { status: 500 },
    );
  }
}
