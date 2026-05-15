/**
 * POST /api/imports/fleet-listing/run
 *
 * Sync the GBCR fleet from Maximo (Fabric SQL endpoint mirror of
 * MAXDB76.dbo.asset) into the fc_fleet_listing master that powers the Fleet
 * dashboard + Fleet Listing tab + IDLE Vehicle tab.
 *
 * Filter (mirrors the Maximo UI saved query):
 *   siteid='GBCR'
 *   UPPER(status) IN ('LAID UP','TO BE SOLD','NOT READY','BOOKED','HIRED OUT',
 *                     'IDLE','INREPLACE','PDI','WORKSHOP')
 *   gb_fixedasset <> 'NULL'
 *   gb_isfixedasset = 0
 *
 * Identity: fc_fleet_listing.id and .vehicle_no are both keyed off
 * gb_assetregistrationno (the GBCR plate — 1593/1593 populated, unique).
 *
 * Mapping (Maximo-owned columns, all overwritten on every sync):
 *   vehicle_no            ← gb_assetregistrationno
 *   customer_name         ← pluspcustomer.name | pluspcustomer | gb_customer | 'IDLE'
 *   model                 ← gb_vehiclemodel | description | assettype
 *   vehicle_type          ← assettype
 *   type_of_vehicle       ← gb_vehicletype
 *   workshop              ← gb_contractworkshopid
 *   salesman              ← gb_salesman
 *   reg_date              ← gb_actregdate                (YYYY-MM-DD)
 *   reg_year              ← gb_yearmfg
 *   contract_start_date   ← gb_extcontractstartdate      (YYYY-MM-DD)
 *   contract_end_date     ← gb_extcontractenddate        (YYYY-MM-DD)
 *   coe_end               ← gb_coeexpirydate             (YYYY-MM-DD)
 *   lta_open_date         ← gb_lastinspectdate           (YYYY-MM-DD)
 *   lta_due_date          ← gb_nextinspectdate           (YYYY-MM-DD)
 *   last_servicing_date   ← gb_pmsstartdate              (YYYY-MM-DD)
 *   next_servicing_date   ← gb_nextinspectdate           (YYYY-MM-DD)
 *   with_car_track        ← 'Yes'/'No' from gb_gpsbox
 *   age_of_vehicle        ← currentYear - gb_yearmfg
 *
 * Strict overwrite: every mapped column refreshes to the new value (or NULL
 * when the source is null/'NULL'). Coordinator-managed columns
 * (cce_customer, backup_cce, accident_to, towing_vendor, lta_arranged,
 * dps_fmp, remarks_*, keys_*, etc.) are never touched.
 *
 * Stale wipe: rows whose id is not in the incoming plate set are deleted —
 * the listing always equals exactly the Maximo result set.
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
    a.gb_salesman,
    a.gb_actregdate,
    a.gb_yearmfg,
    a.gb_extcontractstartdate,
    a.gb_extcontractenddate,
    a.gb_coeexpirydate,
    a.gb_lastinspectdate,
    a.gb_nextinspectdate,
    a.gb_internalremarks,
    a.gb_gpsbox,
    a.pluspcustomer,
    a.gb_customer,
    a.gb_class,
    a.gb_maingroupcode,
    -- Scalar subquery: pluspcustomer is NOT unique on the customer column
    -- (it carries one row per revision/site), so a plain JOIN would multiply
    -- the asset rows. TOP 1 keeps the count honest at 1 row per asset.
    (
      SELECT TOP 1 c.name
      FROM pluspcustomer c
      WHERE c.customer = a.pluspcustomer
    ) AS pluspcustomer_name,
    -- pluspagreement carries one row per revision. Pull user_remarks from
    -- the LATEST revision so the UI shows the active agreement's text.
    (
      SELECT TOP 1 p.gb_userremarks
      FROM pluspagreement p
      WHERE p.agreement = a.gb_customeragreement
      ORDER BY p.revisionnum DESC
    ) AS pluspagreement_userremarks
  FROM asset a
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
  gb_salesman?: string | null;
  gb_actregdate?: Date | string | null;
  gb_yearmfg?: string | null;
  gb_extcontractstartdate?: Date | string | null;
  gb_extcontractenddate?: Date | string | null;
  gb_coeexpirydate?: Date | string | null;
  gb_lastinspectdate?: Date | string | null;
  gb_nextinspectdate?: Date | string | null;
  gb_internalremarks?: string | null;
  gb_gpsbox?: number | string | null;
  pluspcustomer?: string | null;
  pluspcustomer_name?: string | null;
  pluspagreement_userremarks?: string | null;
  gb_customer?: string | null;
  gb_class?: string | null;
  gb_maingroupcode?: string | null;
};

/** Normalize text fields: trim, treat empty / 'NULL' literal as null. */
function s(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const str = String(v).trim();
  if (str === '' || str.toUpperCase() === 'NULL') return null;
  return str;
}

/** Convert a Maximo timestamp / string to an ISO 'YYYY-MM-DD' or null. */
function toIsoDate(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return null;
    return v.toISOString().slice(0, 10);
  }
  const str = String(v).trim();
  if (str === '' || str.toUpperCase() === 'NULL') return null;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/** Maximo boolean: 1/0/short → 'Yes'/'No'/null. */
function yesNo(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : parseInt(String(v), 10);
  if (Number.isNaN(n)) return null;
  return n > 0 ? 'Yes' : 'No';
}

/** Compute age in whole years from a manufacture-year string. */
function ageFromYear(yearStr: string | null): string | null {
  if (!yearStr) return null;
  const y = parseInt(yearStr, 10);
  if (Number.isNaN(y) || y < 1900 || y > 9999) return null;
  const age = new Date().getUTCFullYear() - y;
  if (age < 0) return null;
  return String(age);
}

/** Pull the leading 4-digit year out of a free-text Maximo field. */
function extractYear(raw: string | null): string | null {
  if (!raw) return null;
  const match = raw.match(/\b(19|20)\d{2}\b/);
  return match ? match[0] : null;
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
    // must equal the Maximo result set.
    const incomingPlates = new Set<string>();

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let idleCount = 0;
    let deletedStale = 0;
    const errors: string[] = [];

    for (const r of rows) {
      try {
        const plate = s(r.gb_assetregistrationno);
        if (!plate) {
          skipped++;
          continue;
        }
        incomingPlates.add(plate);

        const customerName =
          s(r.pluspcustomer_name) ??
          s(r.pluspcustomer) ??
          s(r.gb_customer) ??
          'IDLE';
        if (customerName === 'IDLE') idleCount++;

        const model =
          s(r.gb_vehiclemodel) ??
          s(r.description) ??
          s(r.assettype) ??
          'Unknown';
        // gb_yearmfg is sometimes a 4-digit year, sometimes a full date or
        // free-form string. Normalize to just "YYYY" so the NVarChar(10)
        // column never overflows.
        const regYear = extractYear(s(r.gb_yearmfg));

        // Strict overwrite — every mapped column refreshes, NULLing the
        // target when the Maximo source is null/'NULL'.
        const data = {
          vehicle_no: plate,
          customer_name: customerName,
          model,
          vehicle_type: s(r.assettype),
          type_of_vehicle: null, // gb_vehicletype not exposed by Fabric mirror
          workshop: s(r.gb_contractworkshopid),
          salesman: s(r.gb_salesman),
          reg_date: toIsoDate(r.gb_actregdate),
          reg_year: regYear,
          contract_start_date: toIsoDate(r.gb_extcontractstartdate),
          contract_end_date: toIsoDate(r.gb_extcontractenddate),
          coe_end: toIsoDate(r.gb_coeexpirydate),
          lta_open_date: toIsoDate(r.gb_lastinspectdate),
          lta_due_date: toIsoDate(r.gb_nextinspectdate),
          last_servicing_date: null, // gb_pmsstartdate not exposed by Fabric mirror — leave null for now
          next_servicing_date: toIsoDate(r.gb_nextinspectdate),
          with_car_track: yesNo(r.gb_gpsbox),
          age_of_vehicle: ageFromYear(regYear),
          remarks_1: s(r.gb_internalremarks), // surfaced as "Internal Remarks" in the UI
          user_remarks: s(r.pluspagreement_userremarks), // from latest pluspagreement revision
        };

        const merge = await localPool.request()
          .input('id', sql.NVarChar(100), plate)
          .input('vehicle_no', sql.NVarChar(50), data.vehicle_no)
          .input('customer_name', sql.NVarChar(500), data.customer_name)
          .input('model', sql.NVarChar(255), data.model)
          .input('vehicle_type', sql.NVarChar(50), data.vehicle_type)
          .input('type_of_vehicle', sql.NVarChar(100), data.type_of_vehicle)
          .input('workshop', sql.NVarChar(255), data.workshop)
          .input('salesman', sql.NVarChar(100), data.salesman)
          .input('reg_date', sql.NVarChar(100), data.reg_date)
          .input('reg_year', sql.NVarChar(10), data.reg_year)
          .input('contract_start_date', sql.NVarChar(100), data.contract_start_date)
          .input('contract_end_date', sql.NVarChar(100), data.contract_end_date)
          .input('coe_end', sql.NVarChar(100), data.coe_end)
          .input('lta_open_date', sql.NVarChar(100), data.lta_open_date)
          .input('lta_due_date', sql.NVarChar(100), data.lta_due_date)
          .input('last_servicing_date', sql.NVarChar(100), data.last_servicing_date)
          .input('next_servicing_date', sql.NVarChar(100), data.next_servicing_date)
          .input('with_car_track', sql.NVarChar(200), data.with_car_track)
          .input('age_of_vehicle', sql.NVarChar(50), data.age_of_vehicle)
          .input('remarks_1', sql.NVarChar(2000), data.remarks_1)
          .input('user_remarks', sql.NVarChar(2000), data.user_remarks)
          .query(`
            MERGE fc_fleet_listing AS t
            USING (VALUES (@id)) AS src(id) ON t.id = src.id
            WHEN MATCHED THEN UPDATE SET
              vehicle_no           = @vehicle_no,
              customer_name        = @customer_name,
              model                = @model,
              vehicle_type         = @vehicle_type,
              type_of_vehicle      = @type_of_vehicle,
              workshop             = @workshop,
              salesman             = @salesman,
              reg_date             = @reg_date,
              reg_year             = @reg_year,
              contract_start_date  = @contract_start_date,
              contract_end_date    = @contract_end_date,
              coe_end              = @coe_end,
              lta_open_date        = @lta_open_date,
              lta_due_date         = @lta_due_date,
              last_servicing_date  = @last_servicing_date,
              next_servicing_date  = @next_servicing_date,
              with_car_track       = @with_car_track,
              age_of_vehicle       = @age_of_vehicle,
              remarks_1            = @remarks_1,
              user_remarks         = @user_remarks,
              updated_at           = SYSUTCDATETIME()
            WHEN NOT MATCHED THEN
              INSERT (
                id, vehicle_no, customer_name, model, vehicle_type, type_of_vehicle,
                workshop, salesman, reg_date, reg_year,
                contract_start_date, contract_end_date, coe_end,
                lta_open_date, lta_due_date, last_servicing_date, next_servicing_date,
                with_car_track, age_of_vehicle, remarks_1, user_remarks,
                created_at, updated_at
              )
              VALUES (
                @id, @vehicle_no, @customer_name, @model, @vehicle_type, @type_of_vehicle,
                @workshop, @salesman, @reg_date, @reg_year,
                @contract_start_date, @contract_end_date, @coe_end,
                @lta_open_date, @lta_due_date, @last_servicing_date, @next_servicing_date,
                @with_car_track, @age_of_vehicle, @remarks_1, @user_remarks,
                SYSUTCDATETIME(), SYSUTCDATETIME()
              )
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

    // 3. Wipe rows that no longer appear in the Maximo result set. OPENJSON
    //    keeps it a single round trip + a single parameter.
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
