import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT i.id, i.vehicle_assetnum, i.vehicle_regno, i.inspection_type, i.status,
             i.inspection_date, i.mileage_reading, i.fuel_level,
             i.exterior_condition, i.interior_condition, i.functionality_check,
             i.tire_condition, i.safety_equipment, i.overall_notes,
             i.customer_acknowledged, i.created_at,
             u.full_name AS inspector_name
      FROM inspections i
      LEFT JOIN users u ON u.id = i.inspector_id
      ORDER BY i.inspection_date DESC
    `);

    return NextResponse.json({ success: true, data: result.recordset });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load inspections' }, { status: 500 });
  }
}
