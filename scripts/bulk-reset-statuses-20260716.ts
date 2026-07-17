/**
 * One-off (2026-07-16, user-approved): reset Replacement Pool and the
 * Available/ST/TD/Workshop availability register to status 'Available'.
 *
 * Order of operations:
 *   1. Backup every affected row into fc_status_backup_20260716.
 *   2. Cleanly release ALL open replacement covers (chain events closed,
 *      availability mirror synced, detailing jobs cleared) via the same
 *      helpers the unassign endpoint uses — no orphaned state.
 *   3. Bulk UPDATE both tables to 'Available' (clears replacement_for /
 *      replacement_info).
 *   4. Cascade to canonical vehicle_statuses (AVAILABLE) per the dual-master
 *      rule — best-effort per plate, failures logged not fatal.
 *
 * Restore: fc_status_backup_20260716 holds (source_table, row_id, vehicle,
 * status, replacement_for) as of the run.
 *
 * Run: npx tsx scripts/bulk-reset-statuses-20260716.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';
import { releasePreviousCover } from '../src/server/replacements/chain';
import { db } from '../src/server/db';
import { changeVehicleStatus } from '../src/server/mutations/vehicleStatusChange';

const ACTOR = 'bulk-reset-20260716';

async function main() {
  const pool = await getPool();

  // 1 ── Backup
  await pool.request().query(`
    IF OBJECT_ID(N'fc_status_backup_20260716', N'U') IS NULL
    BEGIN
      CREATE TABLE fc_status_backup_20260716 (
        id INT IDENTITY(1,1) PRIMARY KEY,
        source_table NVARCHAR(50) NOT NULL,
        row_id NVARCHAR(100) NOT NULL,
        vehicle NVARCHAR(50) NULL,
        status NVARCHAR(100) NULL,
        replacement_for NVARCHAR(100) NULL,
        backed_up_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      );
    END
  `);
  const b1 = await pool.request().query(`
    INSERT INTO fc_status_backup_20260716 (source_table, row_id, vehicle, status, replacement_for)
    SELECT 'fc_replacement_pool', CAST(id AS NVARCHAR(100)), vehicle, status, replacement_for
    FROM fc_replacement_pool
    WHERE status IS NULL OR status <> 'Available'
  `);
  const b2 = await pool.request().query(`
    INSERT INTO fc_status_backup_20260716 (source_table, row_id, vehicle, status, replacement_for)
    SELECT 'fc_vehicle_availability', CAST(id AS NVARCHAR(100)), vehicle_no, status, replacement_info
    FROM fc_vehicle_availability
    WHERE source_tab = 'AVAILABLE' AND (status IS NULL OR status <> 'Available')
  `);
  console.log(`backup: pool ${b1.rowsAffected[0]} rows, availability ${b2.rowsAffected[0]} rows`);

  // 2 ── Release every open cover cleanly
  const covers = await pool.request().query(`
    SELECT DISTINCT UPPER(LTRIM(RTRIM(covering_vehicle))) AS plate
    FROM fc_replacement_events WHERE released_at IS NULL
    UNION
    SELECT DISTINCT UPPER(LTRIM(RTRIM(vehicle))) AS plate
    FROM fc_replacement_pool
    WHERE status = 'Replacement' AND replacement_for IS NOT NULL AND LTRIM(RTRIM(replacement_for)) <> ''
      AND vehicle IS NOT NULL AND LTRIM(RTRIM(vehicle)) <> ''
  `);
  for (const r of covers.recordset as Array<{ plate: string }>) {
    await releasePreviousCover(pool, r.plate, { releasedBy: ACTOR, releasedStatus: 'Available' });
    await pool.request()
      .input('veh', sql.NVarChar(50), r.plate)
      .query(`
        UPDATE fc_detailing_jobs
        SET replacement_vehicle = NULL, replacement_vehicle_model = NULL,
            rpl_veh_location = NULL, replacement_decision = NULL, updated_at = GETDATE()
        WHERE UPPER(replacement_vehicle) = @veh
      `);
    console.log(`released cover ${r.plate}`);
  }

  // 3 ── Bulk flip
  const u1 = await pool.request().query(`
    UPDATE fc_replacement_pool
    SET status = 'Available', replacement_for = NULL, updated_at = GETDATE()
    WHERE status IS NULL OR status <> 'Available'
  `);
  const u2 = await pool.request().query(`
    UPDATE fc_vehicle_availability
    SET status = 'Available', replacement_info = NULL, updated_at = SYSUTCDATETIME()
    WHERE source_tab = 'AVAILABLE' AND (status IS NULL OR status <> 'Available')
  `);
  console.log(`updated: pool ${u1.rowsAffected[0]} rows, availability ${u2.rowsAffected[0]} rows`);

  // 4 ── Canonical cascade (best-effort)
  const plates = await pool.request().query(`
    SELECT DISTINCT UPPER(LTRIM(RTRIM(vehicle))) AS plate FROM fc_status_backup_20260716
    WHERE source_table = 'fc_replacement_pool' AND vehicle IS NOT NULL
    UNION
    SELECT DISTINCT UPPER(LTRIM(RTRIM(vehicle))) AS plate FROM fc_status_backup_20260716
    WHERE source_table = 'fc_vehicle_availability' AND vehicle IS NOT NULL
  `);
  let synced = 0, skipped = 0;
  for (const r of plates.recordset as Array<{ plate: string }>) {
    try {
      const v = await db.vehicle.findUnique({ where: { vehicleNumber: r.plate }, select: { id: true } });
      if (!v) { skipped++; continue; }
      await changeVehicleStatus({ vehicleId: v.id, newCode: 'AVAILABLE', source: 'REPLACEMENT_POOL', actorUserId: 1 });
      synced++;
    } catch {
      skipped++; // invalid transition or missing row — non-fatal by design
    }
  }
  console.log(`canonical sync: ${synced} synced, ${skipped} skipped (missing vehicles row or invalid transition)`);
  console.log('Done.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Bulk reset failed:', err);
  process.exit(1);
});
