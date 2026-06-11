import { getPool, sql } from '@/lib/db';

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
