import { getPool, getReadPool, sql } from '@/lib/db';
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

/**
 * Merge `newUrls` into fc_detailing_jobs.photo_urls for the given job:
 * read the current JSON array, append, dedupe (order-preserving), write back.
 *
 * Returns false when the job row doesn't exist, true otherwise.
 */
export async function mergeDetailingJobPhotoUrls(
  jobId: string,
  newUrls: string[],
): Promise<boolean> {
  const pool = await getPool();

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
): Promise<void> {
  if (urls.length === 0) return;
  const pool = await getPool();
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
 * separately — this column only carries the Front/Back/OBU categorization.
 *
 * Returns false when the job row doesn't exist, true otherwise.
 */
export async function mergeChecklistPhotos(
  jobId: string,
  incoming: Partial<Record<ChecklistCategory, string[]>>,
): Promise<boolean> {
  const pool = await getPool();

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
