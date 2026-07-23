import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

/**
 * GET /api/detailing/vehicle-suggest?q=SNV
 * Plate autosuggest for the job forms — fleet-listing vehicles whose plate
 * starts with the typed prefix, with model/customer for context.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const q = (request.nextUrl.searchParams.get('q') ?? '').trim().toUpperCase().slice(0, 20);
    if (q.length < 2) return NextResponse.json({ success: true, data: [] });

    const pool = await getReadPool();
    const result = await pool.request()
      .input('q', sql.NVarChar(25), `${q}%`)
      .query(`
        SELECT TOP 8 vehicle_no, model, customer_name
        FROM fc_fleet_listing
        WHERE UPPER(LTRIM(RTRIM(vehicle_no))) LIKE @q
        ORDER BY vehicle_no
      `);

    const data = result.recordset.map((r: Record<string, unknown>) => {
      const customer = String(r.customer_name ?? '').trim();
      return {
        plate: String(r.vehicle_no ?? '').trim(),
        model: String(r.model ?? '').trim() || null,
        customer: customer && customer.toUpperCase() !== 'IDLE' ? customer : null,
      };
    }).filter((r) => r.plate);

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
