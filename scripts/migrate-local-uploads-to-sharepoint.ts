/**
 * Backfill local disk uploads into SharePoint + fc_sharepoint_files.
 *
 * Covers:
 *   public/uploads/**  → /uploads/…
 *   storage/**         → /api/files/… (+ Photo rows → /api/uploads/{id})
 *
 * Idempotent: skips app URLs already mapped. Requires SHAREPOINT_ENABLED=true
 * and Graph access to PowerAppForm.
 *
 *   npx tsx scripts/migrate-local-uploads-to-sharepoint.ts
 *   npx tsx scripts/migrate-local-uploads-to-sharepoint.ts --dry-run
 *   npx tsx scripts/migrate-local-uploads-to-sharepoint.ts --limit=20
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local', override: true });

import fs from 'node:fs/promises';
import path from 'node:path';
import { uploadsRoot, fileStorageRoot } from '../src/lib/runtimeRoots';
import {
  findSharePointByAppUrl,
  insertSharePointMapping,
  normalizeAppUrl,
} from '../src/server/sharepoint/mapping';
import {
  isSharePointEnabled,
  sharePointRootFolder,
  uploadFile,
} from '../src/server/sharepoint/client';
import { sanitizeCategory, sanitizeVehicleFolder } from '../src/server/sharepoint/store';
import { getPool } from '../src/lib/db';

const DRY = process.argv.includes('--dry-run');
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const LIMIT = limitArg ? Number(limitArg.split('=')[1]) : Infinity;

function contentTypeFor(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return (
    {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.heic': 'image/heic',
      '.heif': 'image/heif',
      '.pdf': 'application/pdf',
      '.mp4': 'video/mp4',
      '.mov': 'video/quicktime',
      '.webm': 'video/webm',
      '.txt': 'text/plain',
    }[ext] || 'application/octet-stream'
  );
}

async function walkFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(dir: string) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else if (e.isFile()) out.push(full);
    }
  }
  await walk(root);
  return out;
}

/** Infer plate + category from a public/uploads relative key. */
function parseUploadsKey(rel: string): { vehicle: string | null; category: string } {
  const parts = rel.split(/[/\\]/).filter(Boolean);
  // Common shapes:
  //   breakdown-photos/unlinked/<file>
  //   breakdown-photos/unlinked/<owner>/<file>
  //   mobile-photos/SBA1234A/<file>
  const category = sanitizeCategory(parts[0] || 'misc');
  const plateSeg = (parts[1] ?? '').trim();
  if (!plateSeg || plateSeg === 'unlinked' || plateSeg === '_unlinked') {
    return { vehicle: null, category };
  }
  const plate = sanitizeVehicleFolder(plateSeg);
  return { vehicle: plate === '_unlinked' ? null : plate, category };
}

async function migrateOne(opts: {
  diskPath: string;
  appUrl: string;
  category: string;
  vehicleNumber: string | null;
}): Promise<'skipped' | 'uploaded' | 'failed'> {
  const appUrl = normalizeAppUrl(opts.appUrl);
  const existing = await findSharePointByAppUrl(appUrl);
  if (existing) return 'skipped';

  if (DRY) {
    console.log(`[dry-run] would upload ${opts.diskPath} → ${appUrl}`);
    return 'uploaded';
  }

  try {
    const buffer = await fs.readFile(opts.diskPath);
    const filename = path.basename(opts.diskPath);
    const uploaded = await uploadFile(
      [sharePointRootFolder(), sanitizeVehicleFolder(opts.vehicleNumber), sanitizeCategory(opts.category)],
      filename,
      buffer,
      contentTypeFor(opts.diskPath),
    );
    await insertSharePointMapping({
      appUrl,
      driveItemId: uploaded.id,
      webUrl: uploaded.webUrl || null,
      vehicleNumber: opts.vehicleNumber,
      category: sanitizeCategory(opts.category),
      contentType: contentTypeFor(opts.diskPath),
    });
    console.log(`OK ${appUrl}`);
    return 'uploaded';
  } catch (err) {
    console.error(`FAIL ${appUrl}:`, err instanceof Error ? err.message : err);
    return 'failed';
  }
}

async function main() {
  if (!isSharePointEnabled() && !DRY) {
    console.error('Set SHAREPOINT_ENABLED=true before migrating (or pass --dry-run).');
    process.exit(1);
  }

  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  let seen = 0;

  const uploadsDir = uploadsRoot();
  console.log(`Scanning ${uploadsDir} …`);
  for (const diskPath of await walkFiles(uploadsDir)) {
    if (seen >= LIMIT) break;
    const rel = path.relative(uploadsDir, diskPath).replace(/\\/g, '/');
    if (!rel || rel.startsWith('..')) continue;
    const { vehicle, category } = parseUploadsKey(rel);
    seen += 1;
    const result = await migrateOne({
      diskPath,
      appUrl: `/uploads/${rel}`,
      category,
      vehicleNumber: vehicle,
    });
    if (result === 'uploaded') uploaded += 1;
    else if (result === 'skipped') skipped += 1;
    else failed += 1;
  }

  const storageDir = fileStorageRoot();
  console.log(`Scanning ${storageDir} …`);
  const storageFiles = await walkFiles(storageDir);
  for (const diskPath of storageFiles) {
    if (seen >= LIMIT) break;
    const rel = path.relative(storageDir, diskPath).replace(/\\/g, '/');
    if (!rel || rel.startsWith('..')) continue;
    const parts = rel.split('/');
    const category = sanitizeCategory(parts[0] === 'photos' ? parts[1] || 'photos' : parts[0] || 'misc');
    seen += 1;
    const result = await migrateOne({
      diskPath,
      appUrl: `/api/files/${rel}`,
      category,
      vehicleNumber: null,
    });
    if (result === 'uploaded') uploaded += 1;
    else if (result === 'skipped') skipped += 1;
    else failed += 1;
  }

  // Photo table rows use /api/uploads/{id} while bytes live under storage/{filename}
  try {
    const pool = await getPool();
    const photos = await pool.request().query<{
      id: string;
      filename: string;
      category: string | null;
      mime_type: string | null;
      vehicle_number: string | null;
    }>(`
      SELECT p.id, p.filename, p.category, p.mime_type, v.vehicle_number
      FROM photos p
      LEFT JOIN vehicles v ON v.id = p.vehicle_id
      WHERE p.filename IS NOT NULL AND LTRIM(RTRIM(p.filename)) <> ''
    `);
    console.log(`Photo rows: ${photos.recordset.length}`);
    for (const row of photos.recordset) {
      if (seen >= LIMIT) break;
      const diskPath = path.join(storageDir, ...row.filename.split(/[/\\]/).filter(Boolean));
      try {
        await fs.access(diskPath);
      } catch {
        continue;
      }
      seen += 1;
      const result = await migrateOne({
        diskPath,
        appUrl: `/api/uploads/${row.id}`,
        category: row.category || 'photos',
        vehicleNumber: row.vehicle_number,
      });
      if (result === 'uploaded') uploaded += 1;
      else if (result === 'skipped') skipped += 1;
      else failed += 1;
    }
    await pool.close();
  } catch (err) {
    console.warn('Photo-table pass skipped:', err instanceof Error ? err.message : err);
  }

  console.log(
    JSON.stringify(
      { dryRun: DRY, uploaded, skipped, failed, scanned: seen },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
