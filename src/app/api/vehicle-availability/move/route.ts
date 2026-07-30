import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';

/**
 * POST /api/vehicle-availability/move — move an availability register row to
 * another availability tab (Close Rental / Available / LOUST / Long Term).
 * Category is cleared — the grouping bands are tab-specific. Moving to the
 * Replacement Pool stays on its dedicated endpoint (move-to-pool).
 */

const bodySchema = z.object({
  id: z.number().int().positive(),
  targetTab: z.enum(['CLOSE_RENTAL', 'AVAILABLE', 'LOUST', 'LONG_TERM']),
});

const TAB_LABEL: Record<string, string> = {
  CLOSE_RENTAL: 'Close Rental',
  AVAILABLE: 'Available / ST / TD / Workshop',
  LOUST: 'LOUST',
  LONG_TERM: 'Long Term',
};

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'vehicle-availability', 'move', {
      legacyRoles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'],
    });

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid body' }, { status: 400 });
    }
    const { id, targetTab } = parsed.data;

    const pool = await getPool();
    const rowResult = await pool.request()
      .input('id', sql.Int, id)
      .query('SELECT vehicle_no, source_tab FROM fc_vehicle_availability WHERE id = @id');
    const row = rowResult.recordset[0] as { vehicle_no: string; source_tab: string } | undefined;
    if (!row) return NextResponse.json({ success: false, error: 'Row not found' }, { status: 404 });
    if (row.source_tab === targetTab) {
      return NextResponse.json(
        { success: false, error: `${row.vehicle_no} is already in ${TAB_LABEL[targetTab]}` },
        { status: 400 },
      );
    }

    // Moving into Close Rental flags the vehicle as pending close automatically
    // (matches the ops workbook's Closed Rental List, all "Pending Close Rental").
    const forceStatus = targetTab === 'CLOSE_RENTAL' ? 'Pending Close Rental' : null;

    const req = pool.request()
      .input('id', sql.Int, id)
      .input('tab', sql.NVarChar(20), targetTab);
    if (forceStatus) req.input('status', sql.NVarChar(60), forceStatus);
    await req.query(`
      UPDATE fc_vehicle_availability
      SET source_tab = @tab, category = NULL${forceStatus ? ', status = @status' : ''}, updated_at = SYSUTCDATETIME()
      WHERE id = @id
    `);

    logPatchAudit(
      user,
      'vehicle-availability',
      'fc_vehicle_availability',
      String(id),
      { sourceTab: targetTab, movedFrom: row.source_tab },
      { sourceTab: 'source_tab', movedFrom: 'moved_from' },
    ).catch((e) => console.error('[availability move] audit failed:', e));

    return NextResponse.json({
      success: true,
      data: { vehicle: row.vehicle_no, targetTab, targetLabel: TAB_LABEL[targetTab] },
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[availability move]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
