import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

/**
 * GET /api/fleet/vehicle-lookup?vehicleNumber=FA-GBCR-07542
 *
 * Returns the fields needed to auto-populate an Add Accident form:
 * - CCE owner (from vehicles)
 * - Salesperson, customer, and excess amounts (from the latest active fc_agreements row)
 *
 * If no agreement exists for the vehicle, agreement fields are returned as null
 * but the CCE field is still populated from the vehicles row when available.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const vehicleNumber = request.nextUrl.searchParams.get('vehicleNumber')?.trim();
    if (!vehicleNumber) {
      return NextResponse.json(
        { success: false, error: 'vehicleNumber is required' },
        { status: 400 },
      );
    }

    const pool = await getReadPool();

    // Pick the latest agreement for this asset, preferring ACTIVE rows and
    // falling back to the most recent by enddate.
    const result = await pool
      .request()
      .input('vn', sql.VarChar(50), vehicleNumber)
      .query(`
        SELECT TOP 1
          v.cce_owner                AS cce_owner,
          a.salesman                 AS salesman,
          a.customer_code            AS customer_code,
          a.customer_name            AS customer_name,
          a.third_party_excess       AS third_party_excess,
          a.own_damage_excess        AS own_damage_excess,
          a.malaysia_excess          AS malaysia_excess,
          a.windscreen_excess        AS windscreen_excess
        FROM vehicles v
        LEFT JOIN fc_agreements a
          ON a.asset_num = v.vehicle_number
          OR a.asset_registration_no = v.vehicle_number
        WHERE v.vehicle_number = @vn
        ORDER BY
          CASE WHEN a.status = 'ACTIVE' THEN 0 ELSE 1 END,
          a.enddate DESC
      `);

    // If the vehicle row doesn't exist, fall back to agreement-only lookup
    // so callers still get customer/salesperson/excess values when possible.
    let row = result.recordset[0] as Record<string, unknown> | undefined;
    let cce: unknown = row?.cce_owner ?? null;

    if (!row) {
      const agreementOnly = await pool
        .request()
        .input('vn', sql.VarChar(50), vehicleNumber)
        .query(`
          SELECT TOP 1
            a.salesman           AS salesman,
            a.customer_code      AS customer_code,
            a.customer_name      AS customer_name,
            a.third_party_excess AS third_party_excess,
            a.own_damage_excess  AS own_damage_excess,
            a.malaysia_excess    AS malaysia_excess,
            a.windscreen_excess  AS windscreen_excess
          FROM fc_agreements a
          WHERE a.asset_num = @vn OR a.asset_registration_no = @vn
          ORDER BY
            CASE WHEN a.status = 'ACTIVE' THEN 0 ELSE 1 END,
            a.enddate DESC
        `);
      row = agreementOnly.recordset[0] as Record<string, unknown> | undefined;
      cce = null;
    }

    const data = {
      vehicleNumber,
      cce: cce ?? null,
      salesperson: row?.salesman ?? null,
      customerCode: row?.customer_code ?? null,
      customer: row?.customer_name ?? null,
      thirdPartyExcess: row?.third_party_excess ?? null,
      odExcess: row?.own_damage_excess ?? null,
      malaysiaExcess: row?.malaysia_excess ?? null,
      windscreenExcess: row?.windscreen_excess ?? null,
    };

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
