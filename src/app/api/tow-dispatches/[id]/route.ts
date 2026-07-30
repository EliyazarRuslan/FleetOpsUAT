import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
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

type Status = 'REQUESTED' | 'DISPATCHED' | 'ARRIVED' | 'COMPLETED' | 'CANCELLED';

const TRANSITIONS: Record<Status, Status[]> = {
  REQUESTED: ['DISPATCHED', 'CANCELLED'],
  DISPATCHED: ['ARRIVED', 'CANCELLED'],
  ARRIVED: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const patchSchema = z.object({
  status: z.enum(['REQUESTED', 'DISPATCHED', 'ARRIVED', 'COMPLETED', 'CANCELLED']).optional(),
  costAmount: z.number().nonnegative().nullable().optional(),
  destination: z.string().trim().max(255).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  arrivedAt: z.iso.datetime().nullable().optional(),
  completedAt: z.iso.datetime().nullable().optional(),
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
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT td.id, td.breakdown_id, td.vendor_id, td.requested_at, td.arrived_at,
               td.completed_at, td.status, td.cost_amount, td.destination,
               td.requested_by_user_id, td.notes,
               v.name AS vendor_name, v.phone AS vendor_phone, v.email AS vendor_email,
               bc.summary AS breakdown_summary, bc.status AS breakdown_status,
               bc.vehicle_id AS breakdown_vehicle_id
        FROM fc_tow_dispatches td
        LEFT JOIN fc_tow_vendors v ON v.id = td.vendor_id
        LEFT JOIN breakdown_cases bc ON bc.id = td.breakdown_id
        WHERE td.id = @id
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Tow dispatch not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: result.recordset[0] });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[tow-dispatches]', error);
    return NextResponse.json({ success: false, error: 'Failed to load tow dispatch' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'recoveries', 'tow-dispatch', { legacyRoles: TOW_WRITE_ROLES });

    const { id } = await params;
    const body = await request.json().catch(() => null);
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const pool = await getPool();
    const existing = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT id, status, cost_amount
        FROM fc_tow_dispatches
        WHERE id = @id
      `);
    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Tow dispatch not found' }, { status: 404 });
    }
    const current = existing.recordset[0] as {
      status: Status;
      cost_amount: number | string | null;
    };

    const sets: string[] = [];
    const req = pool.request().input('id', sql.NVarChar(100), id);

    let nextStatus: Status | null = null;
    if (parsed.data.status && parsed.data.status !== current.status) {
      const allowed = TRANSITIONS[current.status] ?? [];
      if (!allowed.includes(parsed.data.status)) {
        return NextResponse.json(
          { success: false, error: `Invalid transition: ${current.status} → ${parsed.data.status}` },
          { status: 400 },
        );
      }
      nextStatus = parsed.data.status;
    }

    // Determine effective cost (existing or new)
    let effectiveCost: number | null;
    if (parsed.data.costAmount !== undefined) {
      effectiveCost = parsed.data.costAmount;
    } else if (current.cost_amount === null || current.cost_amount === undefined) {
      effectiveCost = null;
    } else {
      effectiveCost =
        typeof current.cost_amount === 'number' ? current.cost_amount : Number(current.cost_amount);
    }

    if (nextStatus === 'COMPLETED' && (effectiveCost === null || Number.isNaN(effectiveCost))) {
      return NextResponse.json(
        { success: false, error: 'costAmount is required when completing a tow dispatch' },
        { status: 400 },
      );
    }

    if (nextStatus) {
      req.input('status', sql.NVarChar(32), nextStatus);
      sets.push('status = @status');
    }

    if (parsed.data.costAmount !== undefined) {
      req.input('cost_amount', sql.Decimal(12, 2), parsed.data.costAmount);
      sets.push('cost_amount = @cost_amount');
    }
    if (parsed.data.destination !== undefined) {
      req.input('destination', sql.NVarChar(255), parsed.data.destination);
      sets.push('destination = @destination');
    }
    if (parsed.data.notes !== undefined) {
      req.input('notes', sql.NVarChar(1000), parsed.data.notes);
      sets.push('notes = @notes');
    }

    // arrived_at: explicit value wins; else auto-stamp on ARRIVED transition.
    if (parsed.data.arrivedAt !== undefined) {
      req.input(
        'arrived_at',
        sql.DateTime2,
        parsed.data.arrivedAt ? new Date(parsed.data.arrivedAt) : null,
      );
      sets.push('arrived_at = @arrived_at');
    } else if (nextStatus === 'ARRIVED') {
      sets.push('arrived_at = GETDATE()');
    }

    // completed_at: explicit value wins; else auto-stamp on COMPLETED transition.
    if (parsed.data.completedAt !== undefined) {
      req.input(
        'completed_at',
        sql.DateTime2,
        parsed.data.completedAt ? new Date(parsed.data.completedAt) : null,
      );
      sets.push('completed_at = @completed_at');
    } else if (nextStatus === 'COMPLETED') {
      sets.push('completed_at = GETDATE()');
    }

    if (sets.length === 0) {
      return NextResponse.json({ success: false, error: 'No fields to update' }, { status: 400 });
    }

    await req.query(`UPDATE fc_tow_dispatches SET ${sets.join(', ')} WHERE id = @id`);

    logActionAudit(user, {
      action: 'UPDATE', module: 'recoveries', recordTable: 'fc_tow_dispatches', recordId: id,
      oldValue: current.status, newValue: nextStatus ?? current.status,
      summary: `Updated tow dispatch ${id}${nextStatus ? ` → ${nextStatus}` : ''}`,
    }).catch((e) => console.error('[tow-dispatches PATCH] audit failed:', e));

    return NextResponse.json({ success: true, data: { id, status: nextStatus ?? current.status } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[tow-dispatches]', error);
    return NextResponse.json({ success: false, error: 'Failed to update tow dispatch' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'recoveries', 'tow-dispatch', { legacyRoles: TOW_WRITE_ROLES });

    const { id } = await params;
    const pool = await getPool();

    const existing = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT id, status FROM fc_tow_dispatches WHERE id = @id');
    if (existing.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Tow dispatch not found' }, { status: 404 });
    }
    if (existing.recordset[0].status !== 'REQUESTED') {
      return NextResponse.json(
        { success: false, error: 'Only REQUESTED dispatches can be deleted' },
        { status: 400 },
      );
    }

    await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query('DELETE FROM fc_tow_dispatches WHERE id = @id');

    logActionAudit(user, {
      action: 'DELETE', module: 'recoveries', recordTable: 'fc_tow_dispatches', recordId: id,
      summary: `Deleted tow dispatch ${id}`,
    }).catch((e) => console.error('[tow-dispatches DELETE] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[tow-dispatches]', error);
    return NextResponse.json({ success: false, error: 'Failed to delete tow dispatch' }, { status: 500 });
  }
}
