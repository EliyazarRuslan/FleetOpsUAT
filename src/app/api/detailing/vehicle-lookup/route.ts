import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

/**
 * GET /api/detailing/vehicle-lookup?plate=SNU8247B
 * Fleet-listing autofill for the Add New Job modal: model + company (and PIC
 * contract holder) for a plate, so typing the vehicle number populates the
 * rest of the form.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const plate = (request.nextUrl.searchParams.get('plate') ?? '').trim().toUpperCase().slice(0, 20);
    if (!plate) return NextResponse.json({ success: false, error: 'plate required' }, { status: 400 });

    const pool = await getReadPool();
    const result = await pool.request()
      .input('p', sql.NVarChar(50), plate)
      .query(`
        SELECT TOP 1 vehicle_no, model, customer_name, pic_contract
        FROM fc_fleet_listing
        WHERE UPPER(LTRIM(RTRIM(vehicle_no))) = @p
      `);
    const row = result.recordset[0] as
      | { vehicle_no: string; model: string | null; customer_name: string | null; pic_contract: string | null }
      | undefined;

    if (!row) return NextResponse.json({ success: true, data: null });

    const company = row.customer_name && row.customer_name.toUpperCase() !== 'IDLE' ? row.customer_name : null;
    return NextResponse.json({
      success: true,
      data: {
        vehicleNumber: row.vehicle_no,
        vehicleModel: row.model ?? null,
        company,
        picContract: row.pic_contract ?? null,
      },
    });
  } catch (error) {
    console.error('[detailing vehicle-lookup] failed:', error);
    return NextResponse.json({ success: false, error: 'Lookup failed' }, { status: 500 });
  }
}
