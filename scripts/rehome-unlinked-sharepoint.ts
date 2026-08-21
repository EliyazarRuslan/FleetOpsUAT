/**
 * Move SharePoint files out of FleetOps/_unlinked into FleetOps/{plate}/{category}/.
 *
 * FleetOps keeps serving the same app URL (/uploads/…); only the Graph
 * location + mapping.vehicle_number change, so in-app photo open still works.
 *
 * Run: npx tsx scripts/rehome-unlinked-sharepoint.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

import { getPool, getReadPool } from '../src/lib/db';
import { moveItem } from '../src/server/sharepoint/client';
import {
  sanitizeCategory,
  sanitizeVehicleFolder,
  sharePointFolderSegments,
} from '../src/server/sharepoint/store';
import { updateSharePointMappingVehicle } from '../src/server/sharepoint/mapping';

const UNLINKED = '_unlinked';

interface MappingRow {
  id: number;
  app_url: string;
  drive_item_id: string;
  vehicle_number: string | null;
  category: string;
  web_url: string | null;
}

function collectUrls(raw: unknown, into: Map<string, string>, plate: string): void {
  if (plate === UNLINKED) return;
  if (typeof raw === 'string') {
    if (raw.includes('/uploads/') || raw.includes('/api/uploads/') || raw.includes('/api/files/')) {
      // Walk every quoted or unquoted app path in JSON/text blobs.
      const re = /\/(?:uploads|api\/uploads|api\/files)\/[A-Za-z0-9._\-\/]+/g;
      const matches = raw.match(re) ?? [];
      for (const m of matches) {
        const existing = into.get(m);
        if (!existing) into.set(m, plate);
      }
    }
    return;
  }
  if (Array.isArray(raw)) {
    for (const v of raw) collectUrls(v, into, plate);
    return;
  }
  if (raw && typeof raw === 'object') {
    for (const v of Object.values(raw as Record<string, unknown>)) {
      collectUrls(v, into, plate);
    }
  }
}

async function buildUrlToPlate(): Promise<Map<string, string>> {
  const pool = await getReadPool();
  const map = new Map<string, string>();

  const jobs = await pool.request().query<{
    vehicle_number: string | null;
    photo_urls: string | null;
    checklist_photos: string | null;
    workshop_scopes: string | null;
    mobile_draft: string | null;
  }>(`
    SELECT vehicle_number, photo_urls, checklist_photos, workshop_scopes, mobile_draft
    FROM fc_detailing_jobs
    WHERE vehicle_number IS NOT NULL AND LTRIM(RTRIM(vehicle_number)) <> ''
      AND (
        photo_urls IS NOT NULL
        OR checklist_photos IS NOT NULL
        OR workshop_scopes IS NOT NULL
        OR mobile_draft IS NOT NULL
      )
  `);
  for (const j of jobs.recordset) {
    const plate = sanitizeVehicleFolder(j.vehicle_number);
    collectUrls(j.photo_urls, map, plate);
    collectUrls(j.checklist_photos, map, plate);
    collectUrls(j.workshop_scopes, map, plate);
    collectUrls(j.mobile_draft, map, plate);
  }

  const fromCases = await pool.request().query<{
    vehicle_number: string | null;
    photo_urls: string | null;
    checklist_photos: string | null;
    workshop_scopes: string | null;
    mobile_draft: string | null;
  }>(`
    SELECT v.vehicle_number, j.photo_urls, j.checklist_photos, j.workshop_scopes, j.mobile_draft
    FROM fc_detailing_jobs j
    INNER JOIN breakdown_cases bc ON bc.source_detailing_job_id = j.id
    LEFT JOIN vehicles v ON v.id = bc.vehicle_id
    WHERE (j.vehicle_number IS NULL OR LTRIM(RTRIM(j.vehicle_number)) = '')
      AND v.vehicle_number IS NOT NULL AND LTRIM(RTRIM(v.vehicle_number)) <> ''
  `);
  for (const j of fromCases.recordset) {
    const plate = sanitizeVehicleFolder(j.vehicle_number);
    collectUrls(j.photo_urls, map, plate);
    collectUrls(j.checklist_photos, map, plate);
    collectUrls(j.workshop_scopes, map, plate);
    collectUrls(j.mobile_draft, map, plate);
  }

  const reports = await pool.request().query<{ url: string; vehicle_number: string | null }>(`
    SELECT p.url, r.vehicle_number
    FROM breakdown_report_photos p
    INNER JOIN breakdown_reports r ON r.id = p.breakdown_report_id
    WHERE r.vehicle_number IS NOT NULL AND LTRIM(RTRIM(r.vehicle_number)) <> ''
      AND p.url IS NOT NULL
  `);
  for (const r of reports.recordset) {
    const plate = sanitizeVehicleFolder(r.vehicle_number);
    if (plate === UNLINKED) continue;
    map.set(r.url, plate);
  }

  const photos = await pool.request().query<{
    id: string;
    vehicle_number: string | null;
    caption: string | null;
  }>(`
    SELECT p.id, v.vehicle_number, p.caption
    FROM photos p
    LEFT JOIN vehicles v ON v.id = p.vehicle_id
    WHERE v.vehicle_number IS NOT NULL AND LTRIM(RTRIM(v.vehicle_number)) <> ''
  `);
  for (const p of photos.recordset) {
    const plate = sanitizeVehicleFolder(p.vehicle_number);
    if (plate === UNLINKED) continue;
    map.set(`/api/uploads/${p.id}`, plate);
  }

  // Caption "Detailing job {id}" → job plate
  const captioned = await pool.request().query<{
    id: string;
    caption: string | null;
    vehicle_number: string | null;
  }>(`
    SELECT p.id, p.caption, j.vehicle_number
    FROM photos p
    INNER JOIN fc_detailing_jobs j
      ON p.caption LIKE 'Detailing job ' + j.id + '%'
    WHERE j.vehicle_number IS NOT NULL AND LTRIM(RTRIM(j.vehicle_number)) <> ''
  `);
  for (const p of captioned.recordset) {
    const plate = sanitizeVehicleFolder(p.vehicle_number);
    if (plate === UNLINKED) continue;
    map.set(`/api/uploads/${p.id}`, plate);
  }

  return map;
}

async function main() {
  const urlToPlate = await buildUrlToPlate();
  const pool = await getPool();
  const files = await pool.request().query<MappingRow>(`
    SELECT id, app_url, drive_item_id, vehicle_number, category, web_url
    FROM fc_sharepoint_files
    WHERE vehicle_number IS NULL
       OR LTRIM(RTRIM(vehicle_number)) = ''
       OR vehicle_number = '_unlinked'
       OR web_url LIKE '%/_unlinked/%'
    ORDER BY id
  `);

  const byDrive = new Map<string, MappingRow[]>();
  for (const row of files.recordset) {
    const list = byDrive.get(row.drive_item_id) ?? [];
    list.push(row);
    byDrive.set(row.drive_item_id, list);
  }

  let moved = 0;
  let skipped = 0;
  let failed = 0;
  const unresolved: string[] = [];

  for (const [driveItemId, rows] of byDrive) {
    const plate = rows
      .map((r) => urlToPlate.get(r.app_url))
      .find((p): p is string => Boolean(p) && p !== UNLINKED);
    if (!plate) {
      skipped += rows.length;
      unresolved.push(...rows.map((r) => r.app_url));
      continue;
    }
    const category = sanitizeCategory(rows[0]?.category || 'mobile-photos');
    try {
      const dest = sharePointFolderSegments(plate, category);
      const movedItem = await moveItem(driveItemId, dest);
      for (const row of rows) {
        await updateSharePointMappingVehicle(
          row.app_url,
          plate,
          movedItem.id,
          movedItem.webUrl || null,
        );
      }
      moved += rows.length;
      console.log(`moved ${rows[0].app_url} → FleetOps/${plate}/${category}/`);
    } catch (err) {
      failed += rows.length;
      console.error(
        `FAILED ${rows[0].app_url}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  console.log(
    JSON.stringify(
      {
        total: files.recordset.length,
        driveItems: byDrive.size,
        moved,
        skippedNoPlate: skipped,
        failed,
        unresolvedSample: unresolved.slice(0, 15),
      },
      null,
      2,
    ),
  );
  await pool.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
