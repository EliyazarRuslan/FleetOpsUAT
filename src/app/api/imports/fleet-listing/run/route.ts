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
    a.assetnum,
    a.gb_assetregistrationno,
    a.gb_registrationno,
    a.description,
    a.status,
    a.assettype,
    a.gb_vehiclemodel,
    a.gb_fixedasset,
    a.gb_currentloc,
    a.pluscphyloc,
    a.gb_contractworkshopid,
    a.pluspcustomer,
    a.gb_customer,
    a.gb_class,
    a.gb_maingroupcode,
    c.name AS pluspcustomer_name
  FROM asset a
  LEFT JOIN pluspcustomer c ON c.customer = a.pluspcustomer
  WHERE a.siteid = 'GBCR'
    AND UPPER(a.status) IN ('LAID UP','TO BE SOLD','NOT READY','BOOKED','HIRED OUT','IDLE','INREPLACE','PDI','WORKSHOP')
    AND a.gb_fixedasset <> 'NULL'
    AND a.gb_isfixedasset = 0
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
  pluspcustomer_name?: string | null;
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

    // Collect the incoming plate set first so we can wipe stale rows in one
    // statement at the end. "Replace" semantics: the post-sync table size
    // must equal the Maximo result set — no left-over Excel-imported rows
    // or rows that have since dropped out of the GBCR filter.
    const incomingPlates = new Set<string>();

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let idleCount = 0;
    let deletedStale = 0;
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
        incomingPlates.add(plate);

        // Prefer the human-readable customer name (joined from pluspcustomer)
        // over the raw code. Fall back to the code, then gb_customer free-text,
        // then 'IDLE' when nothing is tagged.
        const customerName =
          s(r.pluspcustomer_name) ??
          s(r.pluspcustomer) ??
          s(r.gb_customer) ??
          'IDLE';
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

    // 3. Wipe rows that no longer appear in the Maximo result set. Pass the
    //    plate set as a single JSON parameter and let SQL Server unpack it
    //    with OPENJSON — avoids mssql's flaky temp-table-inside-transaction
    //    bulk insert path and stays well under the 2100-parameter cap.
    if (incomingPlates.size > 0) {
      try {
        const platesJson = JSON.stringify(Array.from(incomingPlates));
        const del = await localPool
          .request()
          .input('plates', sql.NVarChar(sql.MAX), platesJson)
          .query(`
            DELETE FROM fc_fleet_listing
            WHERE id NOT IN (
              SELECT value FROM OPENJSON(@plates)
            );
          `);
        deletedStale = (del.rowsAffected?.[0] as number | undefined) ?? 0;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.warn('[fleet-listing-import] stale wipe failed:', msg);
        errors.push(`stale wipe failed: ${msg}`);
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
        deletedStale,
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
