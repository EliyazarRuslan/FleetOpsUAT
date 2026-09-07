import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getReadPool } from '@/lib/db';
import { mapFleetListingRow, toFleetPlateSummary, type FleetListingRow } from '@/server/mobile/fleetLookupDto';

/** Row cap for the bulk snapshot — the live fleet is ~1,650 active plates
 *  (~340 KB of JSON uncompressed for the full list), so this is a generous
 *  ceiling, not a normal operating limit. Named so the route and its test
 *  agree on what "truncated" means. */
export const FLEET_PLATES_CAP = 5000;

/**
 * GET /api/mobile/fleet-plates
 *
 * Full active-plate snapshot for the mobile New Recovery Job form (Module G —
 * offline phase 2b). `/vehicle-lookup` answers one plate at a time and needs
 * a live connection; this bulk snapshot is cached client-side for 6 h
 * (`useFleetPlates`) so autofill and plate validation still work offline.
 *
 * Response is `{ plates, total, truncated }`, NOT the full `/vehicle-lookup`
 * DTO: `mobile-fleet-plates` is allowlisted in `queryPersistence.ts`, so this
 * payload is written to disk (IndexedDB) for up to 24 h on the phone.
 * `FleetPlateSummary` (see `fleetLookupDto.ts`) deliberately carries no
 * customer name, company, or OBU number — plate + model is all offline
 * validation and non-PII autofill need; those PII fields only ever reach the
 * client through the live, unpersisted `/vehicle-lookup` call.
 *
 * `truncated` flags whether the fleet has grown past {@link FLEET_PLATES_CAP}
 * — the client doesn't surface this to the runner today, just logs it, so a
 * silently incomplete offline cache doesn't go unnoticed if the fleet grows.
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
      SELECT TOP (${FLEET_PLATES_CAP}) vehicle_no, model, customer_name, pic_contract,
             obu_number, fuel_type
      FROM fc_fleet_listing
      WHERE vehicle_no IS NOT NULL AND LTRIM(RTRIM(vehicle_no)) <> ''
      ORDER BY vehicle_no ASC
    `);

    const rows = result.recordset as FleetListingRow[];
    const truncated = rows.length === FLEET_PLATES_CAP;
    if (truncated) {
      console.warn(
        `[mobile fleet-plates] hit the ${FLEET_PLATES_CAP}-row cap — the offline plate cache may be incomplete`,
      );
    }

    const plates = rows.map((row) => toFleetPlateSummary(mapFleetListingRow(row)));
    return NextResponse.json({ success: true, data: { plates, total: rows.length, truncated } });
  } catch (error) {
    console.error('[mobile fleet-plates] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load fleet plates' }, { status: 500 });
  }
}
