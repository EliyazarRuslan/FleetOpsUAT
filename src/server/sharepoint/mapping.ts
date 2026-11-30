/**
 * fc_sharepoint_files — maps FleetOps app-relative URLs (/uploads/…, /api/uploads/…)
 * to SharePoint drive items so the UI can keep using existing URL shapes.
 */
import { getPool, sql } from '@/lib/db';

export interface SharePointFileRow {
  id: number;
  appUrl: string;
  driveItemId: string;
  webUrl: string | null;
  vehicleNumber: string | null;
  category: string;
  contentType: string | null;
  createdAt: Date;
}

function mapRow(r: Record<string, unknown>): SharePointFileRow {
  return {
    id: Number(r.id),
    appUrl: String(r.app_url),
    driveItemId: String(r.drive_item_id),
    webUrl: r.web_url != null ? String(r.web_url) : null,
    vehicleNumber: r.vehicle_number != null ? String(r.vehicle_number) : null,
    category: String(r.category),
    contentType: r.content_type != null ? String(r.content_type) : null,
    createdAt: r.created_at instanceof Date ? r.created_at : new Date(String(r.created_at)),
  };
}

export async function insertSharePointMapping(args: {
  appUrl: string;
  driveItemId: string;
  webUrl: string | null;
  vehicleNumber: string | null;
  category: string;
  contentType: string | null;
}): Promise<void> {
  const pool = await getPool();
  await pool
    .request()
    .input('app_url', sql.NVarChar(500), args.appUrl)
    .input('drive_item_id', sql.NVarChar(200), args.driveItemId)
    .input('web_url', sql.NVarChar(1000), args.webUrl)
    .input('vehicle_number', sql.NVarChar(50), args.vehicleNumber)
    .input('category', sql.NVarChar(80), args.category)
    .input('content_type', sql.NVarChar(120), args.contentType)
    .query(`
      MERGE fc_sharepoint_files AS t
      USING (SELECT @app_url AS app_url) AS s
      ON t.app_url = s.app_url
      WHEN MATCHED THEN UPDATE SET
        drive_item_id = @drive_item_id,
        web_url = @web_url,
        vehicle_number = @vehicle_number,
        category = @category,
        content_type = @content_type
      WHEN NOT MATCHED THEN INSERT
        (app_url, drive_item_id, web_url, vehicle_number, category, content_type, created_at)
      VALUES
        (@app_url, @drive_item_id, @web_url, @vehicle_number, @category, @content_type, SYSUTCDATETIME());
    `);
}

export async function findSharePointByAppUrl(appUrl: string): Promise<SharePointFileRow | null> {
  const pool = await getPool();
  const res = await pool
    .request()
    .input('app_url', sql.NVarChar(500), appUrl)
    .query(`SELECT TOP 1 * FROM fc_sharepoint_files WHERE app_url = @app_url`);
  const row = res.recordset[0] as Record<string, unknown> | undefined;
  return row ? mapRow(row) : null;
}

/** Drop the mapping row of an upload whose SharePoint file was deleted. */
export async function deleteSharePointMapping(appUrl: string): Promise<void> {
  const pool = await getPool();
  await pool.request().input('app_url', sql.NVarChar(500), appUrl).query('DELETE FROM fc_sharepoint_files WHERE app_url = @app_url');
}

/** Normalize variants so `/uploads/a/b` and lookups from media routes match. */
export function normalizeAppUrl(urlOrPath: string): string {
  let u = urlOrPath.trim();
  if (!u.startsWith('/')) u = `/${u}`;
  // Collapse accidental double slashes (not after protocol — we only store paths).
  u = u.replace(/\/{2,}/g, '/');
  return u;
}

export async function updateSharePointMappingVehicle(
  appUrl: string,
  vehicleNumber: string,
  driveItemId?: string,
  webUrl?: string | null,
): Promise<void> {
  const pool = await getPool();
  const req = pool
    .request()
    .input('app_url', sql.NVarChar(500), appUrl)
    .input('vehicle_number', sql.NVarChar(50), vehicleNumber);
  if (driveItemId) {
    req.input('drive_item_id', sql.NVarChar(200), driveItemId);
    req.input('web_url', sql.NVarChar(1000), webUrl ?? null);
    await req.query(`
      UPDATE fc_sharepoint_files
      SET vehicle_number = @vehicle_number,
          drive_item_id = @drive_item_id,
          web_url = COALESCE(@web_url, web_url)
      WHERE app_url = @app_url
    `);
  } else {
    await req.query(`
      UPDATE fc_sharepoint_files
      SET vehicle_number = @vehicle_number
      WHERE app_url = @app_url
    `);
  }
}
