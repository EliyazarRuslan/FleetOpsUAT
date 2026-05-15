/**
 * POST /api/imports/fleet-listing/run
 *
 * Pull the GBCR fleet from Maximo (Fabric SQL endpoint mirror of MAXDB76.dbo.asset)
 * and upsert each vehicle into the local `vehicles` table.
 *
 * Filter (matches the Maximo UI saved query for "active GBCR fleet"):
 *   siteid = 'GBCR'
 *   UPPER(status) IN (LAID UP / TO BE SOLD / NOT READY / BOOKED / HIRED OUT /
 *                     IDLE / INREPLACE / PDI / WORKSHOP)
 *   gb_fixedasset <> 'NULL'          — has a Fixed Asset ID populated
 *   gb_isfixedasset = 0              — operating rental vehicle (not capitalized)
 *
 * Expected row count: ~1593 as of 2026-05-15.
 *
 * Idempotent — re-running just refreshes existing rows.
 * Restricted to super_admin since it touches the fleet master.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getMaxPool } from '@/lib/maxdb';
import { db } from '@/server/db';

const MAXIMO_QUERY = `
  SELECT
    assetnum,
    description,
    status,
    assettype,
    gb_registrationno,
    gb_vehiclemodel,
    gb_fixedasset,
    gb_currentloc,
    pluscphyloc,
    gb_contractworkshopid,
    pluspcustomer,
    gb_customer,
    gb_class,
    gb_maingroupcode
  FROM asset
  WHERE siteid = 'GBCR'
    AND UPPER(status) IN ('LAID UP','TO BE SOLD','NOT READY','BOOKED','HIRED OUT','IDLE','INREPLACE','PDI','WORKSHOP')
    AND gb_fixedasset <> 'NULL'
    AND gb_isfixedasset = 0
`;

type AssetRow = {
  assetnum?: string | null;
  description?: string | null;
  status?: string | null;
  assettype?: string | null;
  gb_registrationno?: string | null;
  gb_vehiclemodel?: string | null;
  gb_fixedasset?: string | null;
  gb_currentloc?: string | null;
  pluscphyloc?: string | null;
  gb_contractworkshopid?: string | null;
  pluspcustomer?: string | null;
  gb_customer?: string | null;
  gb_class?: string | null;
  gb_maingroupcode?: string | null;
};

function s(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const str = String(v).trim();
  if (str === '' || str.toUpperCase() === 'NULL') return null;
  return str;
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json(
      { success: false, error: 'Not authenticated' },
      { status: 401 },
    );
  }
  if (user.role !== 'super_admin') {
    return NextResponse.json(
      { success: false, error: 'Only super_admin may run fleet imports' },
      { status: 403 },
    );
  }

  const startedAt = Date.now();

  try {
    const pool = await getMaxPool();
    const result = await pool.request().query(MAXIMO_QUERY);
    const rows = result.recordset as AssetRow[];

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (const r of rows) {
      try {
        // Vehicle number: prefer the explicit registration number; fall back
        // to description / assetnum so we never lose a record to a missing
        // plate field.
        const vehicleNumber =
          s(r.gb_registrationno) ?? s(r.description) ?? s(r.assetnum);
        if (!vehicleNumber) {
          skipped++;
          continue;
        }

        const data = {
          externalId: s(r.assetnum),
          model:
            s(r.gb_vehiclemodel) ??
            s(r.description) ??
            s(r.assettype) ??
            'Unknown',
          vehicleType: s(r.assettype),
          vehicleClass: s(r.gb_class) ?? s(r.gb_maingroupcode),
          location: s(r.gb_currentloc) ?? s(r.pluscphyloc),
          workshopPreference: s(r.gb_contractworkshopid),
          customerName: s(r.pluspcustomer) ?? s(r.gb_customer),
          fleetSource: 'MAXIMO',
          masterSyncedAt: new Date(),
        };

        const existing = await db.vehicle.findUnique({
          where: { vehicleNumber },
          select: { id: true },
        });

        if (existing) {
          await db.vehicle.update({ where: { vehicleNumber }, data });
          updated++;
        } else {
          await db.vehicle.create({ data: { ...data, vehicleNumber } });
          created++;
        }
      } catch (e) {
        const id = r.assetnum ?? r.gb_registrationno ?? '(unknown)';
        const msg = e instanceof Error ? e.message : String(e);
        const line = `${id}: ${msg}`;
        errors.push(line);
        console.warn('[fleet-listing-import] row failed:', line);
      }
    }

    const elapsedMs = Date.now() - startedAt;

    return NextResponse.json({
      success: true,
      data: {
        scanned: rows.length,
        created,
        updated,
        skipped,
        errors: errors.slice(0, 10),
        elapsedMs,
      },
    });
  } catch (err) {
    console.error('[fleet-listing-import]', err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Import failed',
      },
      { status: 500 },
    );
  }
}
