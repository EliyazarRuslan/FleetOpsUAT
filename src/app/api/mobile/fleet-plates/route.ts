import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getReadPool } from '@/lib/db';
import { mapFleetListingRow, type FleetListingRow } from '@/server/mobile/fleetLookupDto';

/**
 * GET /api/mobile/fleet-plates
 *
 * Full active-plate snapshot for the mobile New Recovery Job form (Module G —
 * offline phase 2b). `/vehicle-lookup` answers one plate at a time and needs
 * a live connection; this bulk DTO is cached client-side for 6 h
 * (`useFleetPlates`) so autofill and plate validation still work offline.
 *
 * Same shape and cleanup rules as `/vehicle-lookup` (see `fleetLookupDto.ts`).
 * Capped at TOP 5000 — the live fleet is ~1,650 rows (~340 KB of JSON
 * uncompressed), well under that cap; see the phase 2b implementation report
 * for the measured count.
 *
 * Auth: mobile bearer JWT.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const pool = await getReadPool();
    const result = await pool.request().query(`
      SELECT TOP 5000 vehicle_no, model, customer_name, pic_contract,
             obu_number, fuel_type
      FROM fc_fleet_listing
      WHERE vehicle_no IS NOT NULL AND LTRIM(RTRIM(vehicle_no)) <> ''
      ORDER BY vehicle_no ASC
    `);

    const rows = result.recordset as FleetListingRow[];
    return NextResponse.json({ success: true, data: rows.map(mapFleetListingRow) });
  } catch (error) {
    console.error('[mobile fleet-plates] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load fleet plates' }, { status: 500 });
  }
}
