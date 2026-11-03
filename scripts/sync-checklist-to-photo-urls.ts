/** One-off: mirror checklist (incl. replacement) URLs into photo_urls.
 *
 *   npx tsx --env-file=.env --env-file=.env.local scripts/sync-checklist-to-photo-urls.ts
 *   npx tsx --env-file=.env --env-file=.env.local scripts/sync-checklist-to-photo-urls.ts --apply
 */
import { getPool, getReadPool } from '../src/lib/db';
import { flattenChecklistPhotoUrls, parseChecklistPhotos } from '../src/lib/detailingChecklist';
import { mergeDetailingJobPhotoUrls, parsePhotoUrls } from '../src/server/detailingPhotos';

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const read = await getReadPool();
  const rows = await read.request().query<{
    id: string;
    detail_id: string | null;
    photo_urls: string | null;
    checklist_photos: string | null;
  }>(`
    SELECT id, detail_id, photo_urls, checklist_photos
    FROM fc_detailing_jobs
    WHERE NULLIF(LTRIM(RTRIM(checklist_photos)), '') IS NOT NULL
  `);

  const drifted: Array<{ id: string; detail_id: string | null; missing: number }> = [];
  for (const row of rows.recordset) {
    const existing = new Set(parsePhotoUrls(row.photo_urls));
    const checklistUrls = flattenChecklistPhotoUrls(parseChecklistPhotos(row.checklist_photos));
    const missing = checklistUrls.filter((u) => !existing.has(u));
    if (missing.length > 0) {
      drifted.push({ id: row.id, detail_id: row.detail_id, missing: missing.length });
    }
  }

  console.table(drifted);
  console.log(`${drifted.length} job(s) have checklist URLs missing from photo_urls.`);
  if (!apply) {
    console.log('Preview only — re-run with --apply to merge.');
    return;
  }

  const write = await getPool();
  let updated = 0;
  for (const row of drifted) {
    const full = rows.recordset.find((r) => r.id === row.id)!;
    const urls = flattenChecklistPhotoUrls(parseChecklistPhotos(full.checklist_photos));
    const ok = await mergeDetailingJobPhotoUrls(row.id, urls, write);
    if (ok) updated += 1;
  }
  console.log(`Updated ${updated} job(s).`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[sync-checklist-to-photo-urls] failed:', err);
    process.exit(1);
  });
