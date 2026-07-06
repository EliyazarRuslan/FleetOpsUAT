/**
 * Fleet Listing sync runner.
 *
 * Pulls the GBCR fleet from Maximo (Fabric SQL endpoint mirror of
 * MAXDB76.dbo.asset) and upserts each row into fc_fleet_listing — the
 * master that powers the Fleet dashboard, Fleet Listing tab, and IDLE
 * Vehicle tab.
 *
 * Callable from:
 *   - the manual HTTP route at /api/imports/fleet-listing/run
 *   - the daily cron job booted by server.ts
 *
 * Skip-if-unchanged:
 *   The runner records last_count + last_marker (MAX(statusdate)) in
 *   fc_sync_state on each successful run. The next invocation pre-flights
 *   the same aggregate against Maximo and returns early when both values
 *   match — that's the "no new vehicle, don't pull" path the cron job
 *   relies on. Pass `force=true` to bypass the check (the HTTP route does
 *   so when an operator hits "Run Import" manually).
 */

import sql from 'mssql';
import { getMaxPool } from '@/lib/maxdb';
import { getPool } from '@/lib/db';

const SOURCE_KEY = 'fleet-listing-maximo';
const DELETE_STALE_ENABLED =
  /^(1|true|yes|on)$/i.test(process.env.FLEET_LISTING_DELETE_STALE ?? '');

const FILTER_WHERE = `
  a.siteid = 'GBCR'
  AND UPPER(a.status) IN ('LAID UP','TO BE SOLD','NOT READY','BOOKED','HIRED OUT','IDLE','INREPLACE','PDI','WORKSHOP')
  AND a.gb_fixedasset <> 'NULL'
  AND a.gb_isfixedasset = 0
`;

const PRECHECK_QUERY = `
  SELECT COUNT(*) AS total,
         CONVERT(varchar(33), MAX(a.statusdate), 126) AS marker
  FROM asset a
  WHERE ${FILTER_WHERE}
`;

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
    (
      SELECT TOP 1 c.name
      FROM pluspcustomer c
      WHERE c.customer = a.pluspcustomer
    ) AS pluspcustomer_name,
    (
      SELECT TOP 1 p.gb_userremarks
      FROM pluspagreement p
      WHERE p.agreement = a.gb_customeragreement
      ORDER BY p.revisionnum DESC
    ) AS pluspagreement_userremarks
  FROM asset a
  WHERE ${FILTER_WHERE}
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

export interface FleetListingImportResult {
  status: 'OK' | 'SKIPPED' | 'ERROR';
  scanned: number;
  created: number;
  updated: number;
  skipped: number;
  idle: number;
  deletedStale: number;
  errors: string[];
  elapsedMs: number;
  /** Pre-flight count from Maximo, used by skip-if-unchanged. */
  sourceCount?: number;
  /** Pre-flight marker (MAX(statusdate)) from Maximo. */
  sourceMarker?: string | null;
  /** Reason given when status='SKIPPED'. */
  skipReason?: string;
}

function s(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const str = String(v).trim();
  if (str === '' || str.toUpperCase() === 'NULL') return null;
  return str;
}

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

function yesNo(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : parseInt(String(v), 10);
  if (Number.isNaN(n)) return null;
  return n > 0 ? 'Yes' : 'No';
}

function ageFromYear(yearStr: string | null): string | null {
  if (!yearStr) return null;
  const y = parseInt(yearStr, 10);
  if (Number.isNaN(y) || y < 1900 || y > 9999) return null;
  const age = new Date().getUTCFullYear() - y;
  if (age < 0) return null;
  return String(age);
}

function extractYear(raw: string | null): string | null {
  if (!raw) return null;
  const match = raw.match(/\b(19|20)\d{2}\b/);
  return match ? match[0] : null;
}

async function readLastState(): Promise<{ lastCount: number | null; lastMarker: string | null }>{
  try {
    const pool = await getPool();
    const r = await pool
      .request()
      .input('source', sql.NVarChar(64), SOURCE_KEY)
      .query('SELECT last_count, last_marker FROM fc_sync_state WHERE source = @source');
    const row = r.recordset[0];
    if (!row) return { lastCount: null, lastMarker: null };
    return {
      lastCount: row.last_count ?? null,
      lastMarker: row.last_marker ?? null,
    };
  } catch {
    return { lastCount: null, lastMarker: null };
  }
}

async function writeState(
  status: FleetListingImportResult['status'],
  count: number | null,
  marker: string | null,
  message: string,
): Promise<void> {
  try {
    const pool = await getPool();
    await pool
      .request()
      .input('source', sql.NVarChar(64), SOURCE_KEY)
      .input('count', sql.Int, count)
      .input('marker', sql.NVarChar(64), marker)
      .input('status', sql.NVarChar(32), status)
      .input('message', sql.NVarChar(2000), message.slice(0, 2000))
      .query(`
        MERGE fc_sync_state AS t
        USING (VALUES (@source)) AS src(source) ON t.source = src.source
        WHEN MATCHED THEN UPDATE SET
          last_count    = @count,
          last_marker   = @marker,
          last_synced_at = SYSUTCDATETIME(),
          last_status   = @status,
          last_message  = @message,
          updated_at    = SYSUTCDATETIME()
        WHEN NOT MATCHED THEN
          INSERT (source, last_count, last_marker, last_synced_at, last_status, last_message)
          VALUES (@source, @count, @marker, SYSUTCDATETIME(), @status, @message);
      `);
  } catch (e) {
    console.warn('[fleet-listing-import] failed to persist sync state:', e);
  }
}

/**
 * Run the Maximo → fc_fleet_listing sync.
 *
 * @param force  when true, skip the count+marker pre-flight check and always
 *               execute the full sync. The HTTP route passes true for manual
 *               "Run Import" clicks; the daily cron passes false.
 */
export async function runFleetListingImport(opts: { force?: boolean } = {}): Promise<FleetListingImportResult> {
  const force = !!opts.force;
  const startedAt = Date.now();
  const errors: string[] = [];

  // 0. Pre-flight: cheap COUNT + MAX(statusdate) on Maximo. If both match the
  //    last successful sync, we have no work to do.
  let sourceCount: number | undefined;
  let sourceMarker: string | null | undefined;
  try {
    const maxPool = await getMaxPool();
    const pre = await maxPool.request().query(PRECHECK_QUERY);
    const row = pre.recordset[0] ?? {};
    sourceCount = row.total ?? 0;
    sourceMarker = (row.marker as string | null) ?? null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[fleet-listing-import] pre-check failed:', msg);
    await writeState('ERROR', null, null, `pre-check: ${msg}`);
    return {
      status: 'ERROR',
      scanned: 0,
      created: 0,
      updated: 0,
      skipped: 0,
      idle: 0,
      deletedStale: 0,
      errors: [msg],
      elapsedMs: Date.now() - startedAt,
    };
  }

  if (!force) {
    const { lastCount, lastMarker } = await readLastState();
    if (
      lastCount !== null &&
      lastCount === sourceCount &&
      (lastMarker ?? null) === (sourceMarker ?? null)
    ) {
      const msg = `Unchanged — count=${sourceCount}, marker=${sourceMarker ?? 'null'}`;
      await writeState('SKIPPED', sourceCount, sourceMarker, msg);
      return {
        status: 'SKIPPED',
        scanned: 0,
        created: 0,
        updated: 0,
        skipped: 0,
        idle: 0,
        deletedStale: 0,
        errors: [],
        elapsedMs: Date.now() - startedAt,
        sourceCount,
        sourceMarker,
        skipReason: msg,
      };
    }
  }

  // 1. Pull the full result set.
  let rows: AssetRow[] = [];
  try {
    const maxPool = await getMaxPool();
    const result = await maxPool.request().query(MAXIMO_QUERY);
    rows = result.recordset as AssetRow[];
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[fleet-listing-import] query failed:', msg);
    await writeState('ERROR', sourceCount ?? null, sourceMarker ?? null, msg);
    return {
      status: 'ERROR',
      scanned: 0,
      created: 0,
      updated: 0,
      skipped: 0,
      idle: 0,
      deletedStale: 0,
      errors: [msg],
      elapsedMs: Date.now() - startedAt,
      sourceCount,
      sourceMarker,
    };
  }

  // 2. Upsert each row into the local fc_fleet_listing master.
  const localPool = await getPool();
  const incomingPlates = new Set<string>();
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let idleCount = 0;
  let deletedStale = 0;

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
        s(r.gb_vehiclemodel) ?? s(r.description) ?? s(r.assettype) ?? 'Unknown';
      const regYear = extractYear(s(r.gb_yearmfg));

      const data = {
        vehicle_no: plate,
        customer_name: customerName,
        model,
        vehicle_type: s(r.assettype),
        type_of_vehicle: null,
        workshop: s(r.gb_contractworkshopid),
        salesman: s(r.gb_salesman),
        reg_date: toIsoDate(r.gb_actregdate),
        reg_year: regYear,
        contract_start_date: toIsoDate(r.gb_extcontractstartdate),
        contract_end_date: toIsoDate(r.gb_extcontractenddate),
        coe_end: toIsoDate(r.gb_coeexpirydate),
        lta_open_date: toIsoDate(r.gb_lastinspectdate),
        lta_due_date: toIsoDate(r.gb_nextinspectdate),
        last_servicing_date: null as string | null,
        next_servicing_date: toIsoDate(r.gb_nextinspectdate),
        with_car_track: yesNo(r.gb_gpsbox),
        age_of_vehicle: ageFromYear(regYear),
        remarks_1: s(r.gb_internalremarks),
        user_remarks: s(r.pluspagreement_userremarks),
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
      if (action === 'INSERT') created++;
      else updated++;
    } catch (e) {
      const id = r.gb_assetregistrationno ?? r.assetnum ?? '(unknown)';
      const msg = e instanceof Error ? e.message : String(e);
      const line = `${id}: ${msg}`;
      errors.push(line);
      console.warn('[fleet-listing-import] row failed:', line);
    }
  }

  // 3. Wipe rows that no longer appear in the Maximo result set only when
  // explicitly approved. During UAT, a bad Fabric filter or partial upstream
  // response should not be able to remove local fleet rows.
  if (DELETE_STALE_ENABLED && incomingPlates.size > 0) {
    try {
      const platesJson = JSON.stringify(Array.from(incomingPlates));
      const del = await localPool
        .request()
        .input('plates', sql.NVarChar(sql.MAX), platesJson)
        .query(`
          DELETE FROM fc_fleet_listing
          WHERE id NOT IN (SELECT value FROM OPENJSON(@plates));
        `);
      deletedStale = (del.rowsAffected?.[0] as number | undefined) ?? 0;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn('[fleet-listing-import] stale wipe failed:', msg);
      errors.push(`stale wipe failed: ${msg}`);
    }
  } else if (!DELETE_STALE_ENABLED) {
    console.log('[fleet-listing-import] stale delete skipped (FLEET_LISTING_DELETE_STALE is not enabled)');
  }

  const elapsedMs = Date.now() - startedAt;
  const summary = `scanned ${rows.length} • created ${created} • updated ${updated} • skipped ${skipped} • idle ${idleCount} • removed ${deletedStale}${errors.length ? ` • errors ${errors.length}` : ''}`;
  await writeState('OK', sourceCount ?? null, sourceMarker ?? null, summary);

  return {
    status: 'OK',
    scanned: rows.length,
    created,
    updated,
    skipped,
    idle: idleCount,
    deletedStale,
    errors: errors.slice(0, 20),
    elapsedMs,
    sourceCount,
    sourceMarker,
  };
}
