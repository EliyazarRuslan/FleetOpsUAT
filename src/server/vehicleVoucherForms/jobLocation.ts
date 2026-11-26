/**
 * Where a voucher's vehicle conditions were done, for the PDF's "Location"
 * line: the job's Address (the planner's Address field; a recovery job's
 * breakdown location), else the workshop of its first visit. The phone's GPS
 * is only the fallback when the job has neither (conditionModel.ts).
 */
import { getReadPool, sql } from '@/lib/db';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

const MAX_LOCATION = 200;

const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

/** Address, else the lowest-numbered visit's workshop; null when the job has neither. */
export function jobLocationOf(address: string | null, workshopScopes: string | null): string | null {
  const fromAddress = clean(address);
  if (fromAddress) return fromAddress.slice(0, MAX_LOCATION);
  const pairs = normalizeWorkshopScopes(workshopScopes)
    .map((p, i) => ({ workshop: clean(p.workshop), order: p.seq ?? i + 1 }))
    .filter((p) => p.workshop !== '')
    .sort((a, b) => a.order - b.order);
  return pairs[0]?.workshop.slice(0, MAX_LOCATION) ?? null;
}

/** Never throws: a voucher must not fail to print because the job could not be read. */
export async function jobLocationFor(jobId: string | null): Promise<string | null> {
  if (!jobId) return null;
  try {
    const pool = await getReadPool();
    const result = await pool
      .request()
      .input('id', sql.NVarChar(100), jobId)
      .query<{ address: string | null; workshop_scopes: string | null }>(
        'SELECT address, workshop_scopes FROM fc_detailing_jobs WHERE id = @id',
      );
    const row = result.recordset[0];
    return row ? jobLocationOf(row.address, row.workshop_scopes) : null;
  } catch (error) {
    console.error(`[voucher-form issue] job ${jobId} location unavailable:`, error);
    return null;
  }
}
