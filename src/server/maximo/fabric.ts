// Read-only Fabric lookups for the Maximo sync: resolve an asset from a plate, read work-order statuses.
// SQL text is built from constants and generated parameter names only; every value is bound.
import sql from 'mssql';
import { getMaxPool } from '@/lib/maxdb';
import { HeldError, TransientError } from '@/lib/maximo/errors';
import type { MaximoAsset, WorkOrderRef, WorkOrderStatus } from '@/lib/maximo/types';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { maximoSiteIds } from './config';

const MAX_WONUMS_PER_QUERY = 200;
const WALL_CLOCK = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

/** statusdate is read as text (style 126) so it is never shifted through a Date; anything else is dropped. */
const wallClockText = (v: unknown): string | null => (typeof v === 'string' && WALL_CLOCK.test(v) ? v : null);

function transient(what: string, error: unknown): TransientError {
  console.error(`[maximo] ${what} failed`, error);
  return new TransientError(`Maximo read failed: ${what}`);
}

export async function resolveFabricAsset(
  plate: string,
  siteIds: readonly string[] = maximoSiteIds(),
): Promise<MaximoAsset> {
  const normalized = typeof plate === 'string' ? normalizeVehiclePlate(plate) : '';
  if (!normalized) throw new HeldError('PLATE_MISSING');

  const siteParams = siteIds.map((_, i) => `@s${i}`).join(', ');
  const query = `SELECT TOP (3) a.assetnum, a.siteid, a.gb_customeragreement AS agreement, a.pluspcustomer AS customer
FROM asset a
WHERE a.siteid IN (${siteParams})
  AND UPPER(REPLACE(REPLACE(a.gb_assetregistrationno, ' ', ''), '-', '')) = @plate
  AND UPPER(a.status) NOT IN ('SOLD', 'DECOMMISSIONED')`;

  let rows: Array<{ assetnum: string; siteid: string; agreement: string | null; customer: string | null }>;
  try {
    const pool = await getMaxPool();
    const request = pool.request();
    siteIds.forEach((id, i) => request.input(`s${i}`, sql.NVarChar, id));
    request.input('plate', sql.NVarChar, normalized);
    rows = (await request.query(query)).recordset;
  } catch (error) {
    throw transient('asset lookup', error);
  }

  if (rows.length === 0) throw new HeldError('ASSET_NOT_FOUND');
  if (rows.length > 1) {
    const numbers = rows.map((r) => r.assetnum).join(', ');
    throw new HeldError('ASSET_AMBIGUOUS', `More than one vehicle in Maximo matches plate ${normalized}: ${numbers}.`);
  }
  const [row] = rows;
  return { assetnum: row.assetnum, siteid: row.siteid, agreement: row.agreement ?? null, customer: row.customer ?? null };
}

function groupBySite(refs: readonly WorkOrderRef[]): Map<string, string[]> {
  const bySite = new Map<string, string[]>();
  for (const ref of refs) {
    const list = bySite.get(ref.siteid) ?? [];
    list.push(ref.wonum);
    bySite.set(ref.siteid, list);
  }
  return bySite;
}

export async function readFabricStatuses(refs: readonly WorkOrderRef[]): Promise<WorkOrderStatus[]> {
  if (refs.length === 0) return [];
  const out: WorkOrderStatus[] = [];
  try {
    const pool = await getMaxPool();
    for (const [siteid, wonums] of groupBySite(refs)) {
      for (let start = 0; start < wonums.length; start += MAX_WONUMS_PER_QUERY) {
        const chunk = wonums.slice(start, start + MAX_WONUMS_PER_QUERY);
        const params = chunk.map((_, i) => `@w${i}`).join(', ');
        const request = pool.request();
        request.input('site', sql.NVarChar, siteid);
        chunk.forEach((wonum, i) => request.input(`w${i}`, sql.NVarChar, wonum));
        const result = await request.query(
          `SELECT w.wonum, w.siteid, w.status, CONVERT(VARCHAR(19), w.statusdate, 126) AS statusdate
FROM workorder w WHERE w.siteid = @site AND w.wonum IN (${params})`,
        );
        for (const row of result.recordset as Array<{ wonum: string; siteid: string; status: string; statusdate: unknown }>) {
          out.push({
            wonum: row.wonum,
            siteid: row.siteid,
            status: row.status,
            statusAt: wallClockText(row.statusdate),
          });
        }
      }
    }
  } catch (error) {
    throw transient('status read', error);
  }
  return out;
}
