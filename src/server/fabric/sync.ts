/**
 * Fabric Vehicle Master Sync
 *
 * Connects to Microsoft Fabric SQL analytics endpoint to pull
 * vehicle master data from Maximo (GBMXDB01V) and upsert into
 * the local vehicles table.
 *
 * Fabric is the AUTHORITY source — when synced, it overrides Excel imports.
 *
 * Requires:
 *   FABRIC_SQL_ENDPOINT — Fabric lakehouse SQL endpoint
 *   FABRIC_MX_DATABASE  — Maximo mirrored database name
 *   DB_SERVER, DB_NAME, DB_USER, DB_PASSWORD — write target
 */

import sql from 'mssql';
import crypto from 'crypto';
import type { FabricVehicleRow, FabricSyncResult } from './types';

function cuid(): string {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(8).toString('hex');
  return `c${ts}${rand}`;
}

function clean(val: unknown): string | null {
  if (val === undefined || val === null || val === '') return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

/** Connect to Fabric SQL analytics endpoint (Azure AD auth) */
async function getFabricPool(): Promise<sql.ConnectionPool> {
  const endpoint = process.env.FABRIC_SQL_ENDPOINT;
  if (!endpoint) throw new Error('FABRIC_SQL_ENDPOINT not configured');

  const config: sql.config = {
    server: endpoint,
    database: process.env.FABRIC_MX_DATABASE || 'GBMXDB01V',
    authentication: {
      type: 'azure-active-directory-default',
      options: {},
    },
    options: {
      encrypt: true,
      port: 1433,
    },
    requestTimeout: 60000,
    connectionTimeout: 30000,
  };

  return new sql.ConnectionPool(config).connect();
}

/** Connect to local GBCR_Platform for writes */
async function getWritePool(): Promise<sql.ConnectionPool> {
  const config: sql.config = {
    server: process.env.DB_SERVER || '',
    database: process.env.DB_NAME || '',
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD,
    port: parseInt(process.env.DB_PORT || '1433'),
    options: { encrypt: true, trustServerCertificate: true },
    requestTimeout: 60000,
  };

  return new sql.ConnectionPool(config).connect();
}

/** Fetch vehicle master from Maximo via Fabric */
async function fetchFromFabric(fabricPool: sql.ConnectionPool): Promise<FabricVehicleRow[]> {
  const result = await fabricPool.request().query<FabricVehicleRow>(`
    SELECT
      ASSETNUM, DESCRIPTION, STATUS, CLASSSTRUCTUREID,
      SITEID, LOCATION, VENDOR, SERIALNUM,
      EQ1, EQ2, EQ3, EQ5,
      CHANGEBY, CHANGEDATE
    FROM dbo.ASSET
    WHERE SITEID = 'GBCR'
      AND STATUS IN ('OPERATING', 'ACTIVE', 'NOT READY')
  `);

  return result.recordset;
}

/** Upsert Fabric vehicles into local DB — wrapped in a transaction */
async function upsertVehicles(
  writePool: sql.ConnectionPool,
  rows: FabricVehicleRow[],
): Promise<FabricSyncResult> {
  const now = new Date();
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  let errors = 0;

  const syncStart = Date.now();
  console.log(`[fabric-sync] Starting upsert of ${rows.length} rows`);

  // Get existing vehicles
  const existing = await writePool.request().query('SELECT id, vehicle_number FROM vehicles');
  const existingMap = new Map(
    existing.recordset.map((r: { id: string; vehicle_number: string }) => [r.vehicle_number, r.id]),
  );

  const transaction = new sql.Transaction(writePool);
  await transaction.begin();

  try {
    for (const row of rows) {
      const vehicleNumber = clean(row.EQ1) ?? clean(row.ASSETNUM);
      if (!vehicleNumber) {
        skipped++;
        continue;
      }

      const vn = vehicleNumber.replace(/\s+/g, '').toUpperCase();
      if (vn.length < 3) {
        skipped++;
        continue;
      }

      try {
        if (existingMap.has(vn)) {
          // Update — Fabric is authority, overwrite non-override fields
          // Sequential: mssql transactions require serial query execution per connection.
          // react-doctor-disable-next-line react-doctor/async-await-in-loop
          await new sql.Request(transaction)
            .input('vn', sql.NVarChar(50), vn)
            .input('ext', sql.NVarChar(100), clean(row.ASSETNUM))
            .input('model', sql.NVarChar(255), clean(row.EQ5) ?? clean(row.DESCRIPTION) ?? 'Unknown')
            .input('loc', sql.NVarChar(255), clean(row.LOCATION))
            .input('src', sql.NVarChar(32), 'FABRIC')
            .input('now', sql.DateTime2, now)
            .query(`UPDATE vehicles SET
                      external_id = @ext,
                      model = @model,
                      location = COALESCE(@loc, location),
                      fleet_source = @src,
                      master_synced_at = @now,
                      updated_at = @now
                    WHERE vehicle_number = @vn`);
          updated++;
        } else {
          // Insert new vehicle from Fabric
          // Sequential: mssql transactions require serial query execution per connection.
          const id = cuid();
          // react-doctor-disable-next-line react-doctor/async-await-in-loop
          await new sql.Request(transaction)
            .input('id', sql.NVarChar(100), id)
            .input('vn', sql.NVarChar(50), vn)
            .input('ext', sql.NVarChar(100), clean(row.ASSETNUM))
            .input('model', sql.NVarChar(255), clean(row.EQ5) ?? clean(row.DESCRIPTION) ?? 'Unknown')
            .input('loc', sql.NVarChar(255), clean(row.LOCATION))
            .input('src', sql.NVarChar(32), 'FABRIC')
            .input('now', sql.DateTime2, now)
            .query(`INSERT INTO vehicles (id, vehicle_number, external_id, model, location,
                      fleet_source, master_synced_at, created_at, updated_at)
                    VALUES (@id, @vn, @ext, @model, @loc, @src, @now, @now, @now)`);
          inserted++;
        }
      } catch {
        errors++;
      }
    }

    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  }

  const elapsed = Date.now() - syncStart;
  console.log(
    `[fabric-sync] Upsert complete: ${inserted} inserted, ${updated} updated, ${skipped} skipped, ${errors} errors in ${elapsed}ms`,
  );

  return { totalFetched: rows.length, inserted, updated, skipped, errors, durationMs: 0 };
}

/** Run a full Fabric → local sync */
export async function syncVehiclesFromFabric(): Promise<FabricSyncResult> {
  const start = Date.now();

  const fabricPool = await getFabricPool();
  let writePool: sql.ConnectionPool | null = null;

  try {
    const rows = await fetchFromFabric(fabricPool);
    writePool = await getWritePool();
    const result = await upsertVehicles(writePool, rows);
    result.durationMs = Date.now() - start;
    return result;
  } finally {
    await fabricPool.close();
    if (writePool) await writePool.close();
  }
}
