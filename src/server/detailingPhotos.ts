import { getPool, getReadPool, sql } from '@/lib/db';
import type { DetailingExecutor } from '@/server/mobile/detailingReportStore';
import {
  normalizeWorkshopScopes,
  type WorkshopScopePair,
} from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import {
  CHECKLIST_CATEGORIES,
  MAX_CHECKLIST_PHOTOS,
  parseChecklistPhotos,
  type ChecklistCategory,
  type ChecklistPhotos,
} from '@/lib/detailingChecklist';

/**
 * fc_detailing_jobs.photo_urls — NVARCHAR(MAX) JSON array of URL strings,
 * e.g. `["/api/uploads/abc","/api/uploads/def"]`. Written by mobile saves
 * and detailing-report submissions; read by the Command Center planner.
 */

/**
 * Parse a photo_urls JSON column value into a string array.
 * Defensive: bad/missing JSON or non-array shapes → [].
 */
export function parsePhotoUrls(raw: unknown): string[] {
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === 'string');
  } catch {
    return [];
  }
}

/**
 * Read one job's photo_urls. Empty array when the job row is gone.
 *
 * The column is an attachment list, not strictly images — generated voucher PDFs
 * are merged into it too (see attachVoucherPdfToJob) — so callers that want
 * pictures must filter.
 */
export async function getDetailingJobPhotoUrls(jobId: string): Promise<string[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ photo_urls: string | null }>(
      'SELECT photo_urls FROM fc_detailing_jobs WHERE id = @id',
    );
  return parsePhotoUrls(result.recordset[0]?.photo_urls);
}

/** Where a job's photos live: the job-level list, the tagged checklist groups
 *  (e.g. Replacement Vehicle) and every visit's own photos (Customer's Vehicle). */
export interface DetailingJobPhotoSources {
  photoUrls: string[];
  checklist: ChecklistPhotos;
  /** Every visit pair's photos, in visit order. */
  visitPhotos: string[];
}

/**
 * Read all three photo columns of one job. Mobile writes each photo to
 * photo_urls AND its group, but older or partial rows may hold a photo in
 * only one place — readers that must show every photo union the three.
 */
export async function getDetailingJobPhotoSources(jobId: string): Promise<DetailingJobPhotoSources> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ photo_urls: string | null; checklist_photos: string | null; workshop_scopes: string | null }>(
      'SELECT photo_urls, checklist_photos, workshop_scopes FROM fc_detailing_jobs WHERE id = @id',
    );
  const row = result.recordset[0];
  return {
    photoUrls: parsePhotoUrls(row?.photo_urls),
    checklist: parseChecklistPhotos(row?.checklist_photos),
    visitPhotos: normalizeWorkshopScopes(row?.workshop_scopes ?? null).flatMap((pair) => pair.photos ?? []),
  };
}

/**
 * Merge `newUrls` into fc_detailing_jobs.photo_urls for the given job:
 * read the current JSON array, append, dedupe (order-preserving), write back.
 *
 * Returns false when the job row doesn't exist, true otherwise.
 */
export async function mergeDetailingJobPhotoUrls(
  jobId: string,
  newUrls: string[],
  executor?: DetailingExecutor,
): Promise<boolean> {
  const pool = executor ?? await getPool();

  const current = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query('SELECT photo_urls FROM fc_detailing_jobs WHERE id = @id');
  if (current.recordset.length === 0) return false;

  const existing = parsePhotoUrls(current.recordset[0].photo_urls);
  const merged = [...new Set([...existing, ...newUrls])];

  await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .input('photo_urls', sql.NVarChar(sql.MAX), JSON.stringify(merged))
    .query(`
      UPDATE fc_detailing_jobs
      SET photo_urls = @photo_urls, updated_at = GETDATE()
      WHERE id = @id
    `);
  return true;
}

/**
 * `list` with every url `isReplaced` names dropped and `next` in the place of
 * the first one (appended when none is in the list); `next` never appears
 * twice. Every other url keeps its place.
 */
export function replacePhotoUrl(list: readonly string[], isReplaced: (url: string) => boolean, next: string): string[] {
  const swapped = list.map((u) => (u !== next && isReplaced(u) ? next : u));
  const withNext = swapped.includes(next) ? swapped : [...swapped, next];
  return [...new Set(withNext)];
}

/**
 * Put `next` into fc_detailing_jobs.photo_urls in place of every url
 * `isReplaced` names — a voucher's newer PDF replacing all of its earlier
 * ones (so replayed or interleaved issues leave one). Read and write run in
 * one transaction holding UPDLOCK on the job row (the same row lock the
 * detailing-report submit takes before it merges photos), so a concurrent
 * locked writer waits and its photos are re-read rather than overwritten.
 * Only urls `isReplaced` names are ever dropped. No write when nothing
 * changes (a replay).
 *
 * Returns false when the job row doesn't exist, true otherwise.
 */
export async function replaceDetailingJobPhotoUrl(
  jobId: string,
  next: string,
  isReplaced: (url: string) => boolean,
): Promise<boolean> {
  const tx = new sql.Transaction(await getPool());
  await tx.begin();
  try {
    const current = await new sql.Request(tx)
      .input('id', sql.NVarChar(100), jobId)
      .query<{ photo_urls: string | null }>(
        'SELECT photo_urls FROM fc_detailing_jobs WITH (UPDLOCK, HOLDLOCK) WHERE id = @id',
      );
    const found = current.recordset.length > 0;
    const existing = found ? parsePhotoUrls(current.recordset[0].photo_urls) : [];
    const replaced = replacePhotoUrl(existing, isReplaced, next);
    const changed = replaced.length !== existing.length || replaced.some((u, i) => u !== existing[i]);
    if (found && changed) {
      await new sql.Request(tx)
        .input('id', sql.NVarChar(100), jobId)
        .input('photo_urls', sql.NVarChar(sql.MAX), JSON.stringify(replaced))
        .query('UPDATE fc_detailing_jobs SET photo_urls = @photo_urls, updated_at = GETDATE() WHERE id = @id');
    }
    await tx.commit();
    return found;
  } catch (error) {
    await tx.rollback().catch((e: unknown) => console.error('[detailing-photos] replace rollback failed:', e));
    throw error;
  }
}

/** Per-pair photo cap — keeps the workshop_scopes JSON bounded. */
const MAX_VISIT_PHOTOS = 30;

/**
 * Attach uploaded photo URLs to the caller's CURRENT visit — the first
 * workshop pair assigned to them still outstanding (falls back to their last
 * pair when everything is done, e.g. photos added right at completion).
 * Append + dedupe, capped at {@link MAX_VISIT_PHOTOS}. No-op when the job has
 * no pairs or none belong to the caller — job-level photo_urls (merged
 * separately) stays the only record for legacy jobs.
 *
 * Same accepted read-modify-write race as scope-completed: a single CCR
 * attaching photos to their own visit makes the window practically harmless.
 */
export async function appendVisitPhotos(
  jobId: string,
  caller: { fullName: string | null; email: string | null },
  urls: string[],
  executor?: DetailingExecutor,
): Promise<void> {
  if (urls.length === 0) return;
  const pool = executor ?? await getPool();
  const row = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ workshop_scopes: string | null }>(
      'SELECT workshop_scopes FROM fc_detailing_jobs WHERE id = @id',
    );
  const raw = row.recordset[0]?.workshop_scopes ?? null;
  const pairs = normalizeWorkshopScopes(raw);
  if (pairs.length === 0) return;

  const meName = (caller.fullName ?? '').trim().toLowerCase();
  const meEmail = (caller.email ?? '').trim().toLowerCase();
  const isMine = (p: WorkshopScopePair): boolean => {
    const pe = (p.ccrEmail ?? '').trim().toLowerCase();
    if (pe) return meEmail !== '' && pe === meEmail;
    return meName !== '' && (p.ccr ?? '').trim().toLowerCase() === meName;
  };
  const mine = pairs.filter(isMine);
  if (mine.length === 0) return;
  const target =
    mine.find((p) => p.completed !== true && p.unsuccessful !== true) ??
    mine[mine.length - 1];

  const merged = [...new Set([...(target.photos ?? []), ...urls])].slice(0, MAX_VISIT_PHOTOS);
  target.photos = merged;
  // Stamp capture time for the newly attached URLs (existing stamps kept).
  const nowIso = new Date().toISOString();
  const photosAt = { ...(target.photosAt ?? {}) };
  for (const u of urls) if (!photosAt[u]) photosAt[u] = nowIso;
  target.photosAt = photosAt;

  await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .input('ws', sql.NVarChar(sql.MAX), JSON.stringify(pairs))
    .query('UPDATE fc_detailing_jobs SET workshop_scopes = @ws WHERE id = @id');
}

/**
 * Merge new Vehicle Checklist photo URLs into fc_detailing_jobs.checklist_photos
 * (read-modify-write per category: append, dedupe, cap at
 * {@link MAX_CHECKLIST_PHOTOS}). Callers merge the same URLs into photo_urls
 * separately (use {@link flattenChecklistPhotoUrls} so Replacement is included)
 * — this column only carries the Front/Back/Dashboard/Replacement categorization.
 *
 * Returns false when the job row doesn't exist, true otherwise.
 */
export async function mergeChecklistPhotos(
  jobId: string,
  incoming: Partial<Record<ChecklistCategory, string[]>>,
  executor?: DetailingExecutor,
): Promise<boolean> {
  const pool = executor ?? await getPool();

  const current = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query('SELECT checklist_photos FROM fc_detailing_jobs WHERE id = @id');
  if (current.recordset.length === 0) return false;

  const existing = parseChecklistPhotos(current.recordset[0].checklist_photos);
  const merged: ChecklistPhotos = { ...existing };
  for (const cat of CHECKLIST_CATEGORIES) {
    const add = incoming[cat] ?? [];
    if (add.length === 0) continue;
    merged[cat] = [...new Set([...existing[cat], ...add])].slice(0, MAX_CHECKLIST_PHOTOS);
  }

  await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .input('checklist', sql.NVarChar(sql.MAX), JSON.stringify(merged))
    .query(`
      UPDATE fc_detailing_jobs
      SET checklist_photos = @checklist, updated_at = GETDATE()
      WHERE id = @id
    `);
  return true;
}

export interface RemovePhotoResult {
  removed: boolean;
  /** Where the URL was found — informational for audit summaries. */
  from: Array<'photo_urls' | 'checklist_photos' | 'workshop_scopes'>;
}

/**
 * Detach one attachment URL from a detailing job everywhere it is referenced:
 * the flat photo_urls list, every Vehicle Checklist slot, and every workshop
 * pair's per-visit photos (+ photosAt stamp). Reference-only — the stored
 * bytes are left alone so the audit trail and any other record pointing at
 * the file stay intact. Returns 'NOT_FOUND' when the job does not exist.
 */
export async function removeDetailingJobPhoto(
  jobId: string,
  url: string,
): Promise<RemovePhotoResult | 'NOT_FOUND'> {
  const pool = await getPool();
  const row = await pool
    .request()
    .input('id', sql.NVarChar(100), jobId)
    .query<{ photo_urls: string | null; checklist_photos: string | null; workshop_scopes: string | null }>(
      'SELECT photo_urls, checklist_photos, workshop_scopes FROM fc_detailing_jobs WHERE id = @id',
    );
  if (row.recordset.length === 0) return 'NOT_FOUND';
  const rec = row.recordset[0];
  const from: RemovePhotoResult['from'] = [];

  const photoUrls = parsePhotoUrls(rec.photo_urls);
  const nextPhotoUrls = photoUrls.filter((u) => u !== url);
  if (nextPhotoUrls.length !== photoUrls.length) from.push('photo_urls');

  const checklist = parseChecklistPhotos(rec.checklist_photos);
  const nextChecklist: ChecklistPhotos = { ...checklist };
  let checklistTouched = false;
  for (const cat of CHECKLIST_CATEGORIES) {
    const filtered = checklist[cat].filter((u) => u !== url);
    if (filtered.length !== checklist[cat].length) {
      checklistTouched = true;
      nextChecklist[cat] = filtered;
    }
  }
  if (checklistTouched) from.push('checklist_photos');

  const pairs = normalizeWorkshopScopes(rec.workshop_scopes);
  let pairsTouched = false;
  for (const p of pairs) {
    if (p.photos?.includes(url)) {
      p.photos = p.photos.filter((u) => u !== url);
      pairsTouched = true;
    }
    if (p.photosAt && url in p.photosAt) {
      const rest = { ...p.photosAt };
      delete rest[url];
      p.photosAt = rest;
      pairsTouched = true;
    }
  }
  if (pairsTouched) from.push('workshop_scopes');

  if (from.length === 0) return { removed: false, from };

  const req = pool.request().input('id', sql.NVarChar(100), jobId);
  const sets: string[] = ['updated_at = GETDATE()'];
  if (from.includes('photo_urls')) {
    req.input('photo_urls', sql.NVarChar(sql.MAX), JSON.stringify(nextPhotoUrls));
    sets.push('photo_urls = @photo_urls');
  }
  if (checklistTouched) {
    req.input('checklist', sql.NVarChar(sql.MAX), JSON.stringify(nextChecklist));
    sets.push('checklist_photos = @checklist');
  }
  if (pairsTouched) {
    req.input('ws', sql.NVarChar(sql.MAX), JSON.stringify(pairs));
    sets.push('workshop_scopes = @ws');
  }
  await req.query(`UPDATE fc_detailing_jobs SET ${sets.join(', ')} WHERE id = @id`);
  return { removed: true, from };
}
