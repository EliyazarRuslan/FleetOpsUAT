import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getReadPool, sql } from '@/lib/db';
import {
  WORKSHOP_INFO_COLUMNS,
  mapFleetListingRow,
  modelOnlyLookup,
  type FleetListingRow,
} from '@/server/mobile/fleetLookupDto';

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
 * `info` is the read-only Workshop information the SRT reads before deciding
 * where the vehicle goes (fleet workshop, accident / towing vendor, key and
 * clause notes). It fills no form field — the SRT picks the workshop.
 *
 * The same lookup fills the Replacement Model. A replacement car is often not
 * in the fleet listing, so a plate the listing lacks falls back to the model
 * in the Replacement Pool, then the Vehicle Availability sheet — the order
 * the web replacement assignment uses (fleet listing is the master for the
 * model, sheet text the fallback).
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
               obu_number, fuel_type, ${WORKSHOP_INFO_COLUMNS.join(', ')}
        FROM fc_fleet_listing
        WHERE UPPER(LTRIM(RTRIM(vehicle_no))) = @p
      `);
    const row = result.recordset[0] as FleetListingRow | undefined;

    if (row) return NextResponse.json({ success: true, data: mapFleetListingRow(row) });

    const pooled = await pool
      .request()
      .input('p', sql.NVarChar(50), plate)
      .query(`
        SELECT TOP 1 plate, make_model FROM (
          SELECT vehicle COLLATE DATABASE_DEFAULT AS plate,
                 make_model COLLATE DATABASE_DEFAULT AS make_model, 1 AS rank_order
          FROM fc_replacement_pool
          WHERE UPPER(LTRIM(RTRIM(vehicle))) = @p
          UNION ALL
          SELECT vehicle_no COLLATE DATABASE_DEFAULT,
                 make_model COLLATE DATABASE_DEFAULT, 2
          FROM fc_vehicle_availability
          WHERE UPPER(LTRIM(RTRIM(vehicle_no))) = @p
        ) found
        WHERE NULLIF(LTRIM(RTRIM(make_model)), '') IS NOT NULL
          AND UPPER(LTRIM(RTRIM(make_model))) <> '#N/A'
        ORDER BY rank_order
      `);
    const sheetRow = pooled.recordset[0] as { plate: unknown; make_model: unknown } | undefined;

    return NextResponse.json({
      success: true,
      data: sheetRow ? modelOnlyLookup(sheetRow.plate, sheetRow.make_model) : null,
    });
  } catch (error) {
    console.error('[mobile vehicle-lookup] failed:', error);
    return NextResponse.json({ success: false, error: 'Lookup failed' }, { status: 500 });
  }
}
