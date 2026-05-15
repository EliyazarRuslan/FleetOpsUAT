/**
 * POST /api/imports/fleet-listing/run
 *
 * Sync the GBCR fleet from Maximo into the fc_fleet_listing master that
 * powers the Fleet dashboard + Fleet Listing tab + IDLE Vehicle tab.
 *
 * Filter (mirrors the Maximo UI saved query):
 *   siteid = 'GBCR'
 *   UPPER(status) IN (LAID UP / TO BE SOLD / NOT READY / BOOKED / HIRED OUT /
 *                     IDLE / INREPLACE / PDI / WORKSHOP)
 *   gb_fixedasset <> 'NULL'
 *   gb_isfixedasset = 0
 *
 * Identity:
 *   - fc_fleet_listing.id and .vehicle_no are both keyed off
 *     gb_assetregistrationno (the real GBCR plate — 1593/1593 populated).
 *   - assetnum is *not* used as the key: most are internal Maximo ids, not
 *     plates.
 *
 * IDLE routing:
 *   - When pluspcustomer + gb_customer are both empty/'NULL', customer_name
 *     is written as 'IDLE' so the row lands in the IDLE Vehicle tab.
 *     Otherwise the row shows up in Fleet Listing under that customer.
 *
 * Idempotent — re-running refreshes Maximo-managed columns and leaves any
 * coordinator-managed columns (cce_customer, backup_cce, lta_*, etc.)
 * untouched.
 */

import { NextRequest, NextResponse } from 'next/server';
import sql from 'mssql';
import { getUserFromRequest } from '@/lib/auth';
import { getMaxPool } from '@/lib/maxdb';
import { getPool } from '@/lib/db';

const MAXIMO_QUERY = `
  SELECT
    assetnum,
    gb_assetregistrationno,
    gb_registrationno,
    description,
    status,
    assettype,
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
  gb_assetregistrationno?: string | null;
  gb_registrationno?: string | null;
  description?: string | null;
  status?: string | null;
  assettype?: string | null;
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
    // 1. Pull from Maximo (Fabric SQL endpoint mirror).
    const maxPool = await getMaxPool();
    const result = await maxPool.request().query(MAXIMO_QUERY);
    const rows = result.recordset as AssetRow[];

    // 2. Upsert each row into the local fc_fleet_listing master.
    const localPool = await getPool();

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let idleCount = 0;
    const errors: string[] = [];

    for (const r of rows) {
      try {
        // gb_assetregistrationno is the plate. Used as both PK (id) and
        // display vehicle_no to keep the listing keyed off the human-readable
        // plate.
        const plate = s(r.gb_assetregistrationno);
        if (!plate) {
          skipped++;
          continue;
        }

        const customer = s(r.pluspcustomer) ?? s(r.gb_customer);
        const customerName = customer ?? 'IDLE';
        if (customerName === 'IDLE') idleCount++;

        const model =
          s(r.gb_vehiclemodel) ?? s(r.description) ?? s(r.assettype) ?? 'Unknown';
        const vehicleType = s(r.assettype);

        // Upsert keyed by id (plate). We use MERGE so Maximo-owned columns
        // refresh on update while coordinator-managed columns
        // (cce_customer, lta_open_date, remarks_*, etc.) are left intact.
        const merge = await localPool.request()
          .input('id', sql.NVarChar(100), plate)
          .input('vehicle_no', sql.NVarChar(50), plate)
          .input('customer_name', sql.NVarChar(500), customerName)
          .input('model', sql.NVarChar(255), model)
          .input('vehicle_type', sql.NVarChar(50), vehicleType)
          .query(`
            MERGE fc_fleet_listing AS t
            USING (VALUES (@id)) AS src(id) ON t.id = src.id
            WHEN MATCHED THEN UPDATE SET
              vehicle_no     = @vehicle_no,
              customer_name  = @customer_name,
              model          = @model,
              vehicle_type   = @vehicle_type,
              updated_at     = SYSUTCDATETIME()
            WHEN NOT MATCHED THEN
              INSERT (id, vehicle_no, customer_name, model, vehicle_type, created_at, updated_at)
              VALUES (@id, @vehicle_no, @customer_name, @model, @vehicle_type, SYSUTCDATETIME(), SYSUTCDATETIME())
            OUTPUT $action AS action;
          `);

        const action = merge.recordset[0]?.action as string | undefined;
        if (action === 'INSERT') {
          created++;
        } else {
          updated++;
        }
      } catch (e) {
        const id = r.gb_assetregistrationno ?? r.assetnum ?? '(unknown)';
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
        idle: idleCount,
        errors: errors.slice(0, 20),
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
