import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

interface LtaRow {
  id: string;
  vehicle_id: string;
  vehicle_number: string;
  status: string | null;
  inspection_open_date: Date | null;
  days_left: number | null;
  svc_days_left: number | null;
  inspection_due_date: Date | null;
  road_tax_expiry: string | null;
  remarks: string | null;
  created_at: Date;
  updated_at: Date;
}

/** Days from now until the due date, floored. Null when no due date. */
function computeDaysLeft(dueDate: Date | null): number | null {
  if (!dueDate) return null;
  return Math.floor((dueDate.getTime() - Date.now()) / 86_400_000);
}

function mapRow(r: LtaRow) {
  return {
    id: r.id,
    vehicleId: r.vehicle_id,
    vehicleNumber: r.vehicle_number,
    status: r.status,
    inspectionOpenDate: r.inspection_open_date ? r.inspection_open_date.toISOString() : null,
    daysLeft: computeDaysLeft(r.inspection_due_date),
    svcDaysLeft: r.svc_days_left,
    inspectionDueDate: r.inspection_due_date ? r.inspection_due_date.toISOString() : null,
    roadTaxExpiry: r.road_tax_expiry,
    remarks: r.remarks,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { id } = await params;

    const pool = await getReadPool();
    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT id, vehicle_id, vehicle_number, status, inspection_open_date,
               days_left, svc_days_left, inspection_due_date, road_tax_expiry,
               remarks, created_at, updated_at
        FROM fc_lta_inspections WHERE id = @id
      `);

    if (result.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: mapRow(result.recordset[0] as LtaRow) });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[lta-inspections GET id]', error);
    return NextResponse.json({ success: false, error: 'Failed to load LTA inspection' }, { status: 500 });
  }
}
