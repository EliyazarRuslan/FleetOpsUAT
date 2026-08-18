import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getReadPool, sql } from '@/lib/db';

/** Trim-or-null a raw DB value; legacy fleet cells storing '#N/A' are null too. */
function clean(v: unknown): string | null {
  const t = v == null ? '' : String(v).trim();
  if (t === '' || t.toUpperCase() === '#N/A') return null;
  return t;
}

/**
 * GET /api/mobile/vehicle-lookup?plate=SNX7040X
 *
 * Fleet-listing autofill for the mobile New Recovery Job form: typing a plate
 * fills model, company, the PIC contract holder and the read-only OBU / fuel
 * pair so the SRT doesn't re-key what the fleet master already knows. Mobile
 * mirror of /api/detailing/vehicle-lookup (that one is web-session gated),
 * trimmed to the fields the mobile form uses.
 *
 * `fuelType` comes back as the fleet-master text ("Petrol Hybrid"), not the
 * detailing form's option code — the recovery form only displays it.
 *
 * Auth: mobile bearer JWT.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const plate = (request.nextUrl.searchParams.get('plate') ?? '')
      .trim()
      .toUpperCase()
      .slice(0, 20);
    if (!plate) {
      return NextResponse.json({ success: false, error: 'plate required' }, { status: 400 });
    }

    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('p', sql.NVarChar(50), plate)
      .query(`
        SELECT TOP 1 vehicle_no, model, customer_name, pic_contract,
               obu_number, fuel_type
        FROM fc_fleet_listing
        WHERE UPPER(LTRIM(RTRIM(vehicle_no))) = @p
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;

    if (!row) return NextResponse.json({ success: true, data: null });

    // 'IDLE' marks an unhired vehicle — there is no customer to autofill.
    const customer = clean(row.customer_name);
    return NextResponse.json({
      success: true,
      data: {
        vehicleNumber: clean(row.vehicle_no),
        vehicleModel: clean(row.model),
        company: customer && customer.toUpperCase() !== 'IDLE' ? customer : null,
        customerName: clean(row.pic_contract),
        obuNumber: clean(row.obu_number),
        fuelType: clean(row.fuel_type),
      },
    });
  } catch (error) {
    console.error('[mobile vehicle-lookup] failed:', error);
    return NextResponse.json({ success: false, error: 'Lookup failed' }, { status: 500 });
  }
}
