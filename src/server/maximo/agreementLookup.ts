import sql from 'mssql';
import { maximoDbState, getMaximoDbPool } from '@/lib/maximoDb';
import { TENANT } from '@/lib/tenant';
import { parseVehiclePlate } from '@/lib/vehiclePlate';
import { AGREEMENT_NO_PATTERN, isLiveAgreementStatus, type AgreementLookup } from '@/lib/agreementStatus';

type Found = Extract<AgreementLookup, { kind: 'found' }>;
type Row = { plate: string; agreementNo: string; status: string | null };
const cache = new Map<string, { until: number; result: AgreementLookup }>();
const pending = new Map<string, Promise<AgreementLookup>>();
const unreachable = { kind: 'unavailable', reason: 'unreachable' } as const;
const unconfigured = { kind: 'unavailable', reason: 'unconfigured' } as const;
let failures: number[] = [];
let blockedUntil = 0;

function unavailable() {
  if (maximoDbState().kind !== 'ready') return unconfigured;
  if (Date.now() < blockedUntil) return unreachable;
}

function statement(byPlate: boolean, keys: string) {
  if (!byPlate) return `
    WITH revisions AS (
      SELECT agreement AS agreementNo, status,
        ROW_NUMBER() OVER (PARTITION BY agreement ORDER BY revisionnum DESC) AS rn
      FROM dbo.PLUSPAGREEMENT WHERE agreement IN (${keys})
    ) SELECT agreementNo, status FROM revisions WHERE rn = 1`;
  return `
    SELECT a.gb_assetregistrationno AS plate, a.gb_customeragreement AS agreementNo, latest.status
    FROM dbo.ASSET a
    OUTER APPLY (
      SELECT TOP 1 p.status FROM dbo.PLUSPAGREEMENT p
      WHERE p.agreement = a.gb_customeragreement ORDER BY p.revisionnum DESC
    ) latest
    WHERE a.siteid = @site AND a.gb_assetregistrationno IN (${keys})
      AND NULLIF(a.gb_customeragreement, '') IS NOT NULL`;
}

// Include pool acquisition in the deadline. Never start SQL after timing out.
async function chunk(values: string[], byPlate: boolean): Promise<Row[]> {
  const down = unavailable();
  if (down) throw down;
  let request: sql.Request | undefined;
  const deadline = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function run() {
    const pool = await getMaximoDbPool();
    deadline.signal.throwIfAborted();
    const req = pool.request();
    request = req;
    if (byPlate) req.input('site', sql.VarChar(16), TENANT.code);
    const keys = values.map((v, i) => {
      req.input('v' + i, sql.VarChar(50), v);
      return '@v' + i;
    });
    return (await req.query<Row>(statement(byPlate, keys.join(',')))).recordset;
  }
  try {
    const rows = await Promise.race([run(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        deadline.abort(unreachable);
        reject(unreachable);
        try { request?.cancel(); } catch (error) { console.error('[agreement] cancellation failed:', error instanceof Error ? error.message : String(error)); }
      }, 2500);
    })]);
    failures = [];
    return rows;
  } catch (error) {
    console.error('[agreement] Maximo lookup failed:', error === unreachable ? 'unreachable (timeout)' : error instanceof Error ? error.message : String(error));
    const now = Date.now();
    failures = [...failures.filter(t => now - t < 30000), now];
    if (failures.length >= 3) {
      blockedUntil = now + 30000;
      // Said once here, not on every call while paused.
      console.error('[agreement] Maximo lookup failed:', 'paused for 30 s after repeated failures');
    }
    throw unreachable;
  } finally {
    clearTimeout(timer);
  }
}

async function rows(values: string[], byPlate: boolean) {
  const keys = [...new Set(values)];
  const result: Row[] = [];
  for (let i = 0; i < keys.length; i += 200) {
    result.push(...await chunk(keys.slice(i, i + 200), byPlate));
  }
  return result;
}

export async function lookupAgreementsByPlates(plates: string[]) {
  const keys = plates.map(parseVehiclePlate).filter((p): p is string => !!p);
  const result = new Map<string, Found>();
  for (const row of await rows(keys, true)) {
    const status = row.status?.trim() || null;
    const agreementNo = row.agreementNo?.trim().toUpperCase();
    // A number a job could not save is not offered, so it can never block saving a job.
    if (agreementNo && AGREEMENT_NO_PATTERN.test(agreementNo)) result.set(row.plate.trim().toUpperCase(), {
      kind: 'found', agreementNo, status, live: isLiveAgreementStatus(status),
    });
  }
  return result;
}

export async function lookupAgreementStatuses(agreementNos: string[]) {
  const keys = agreementNos.map(n => n.trim().toUpperCase()).filter(Boolean);
  const result = new Map<string, string | null>();
  for (const row of await rows(keys, false)) {
    result.set(row.agreementNo.trim().toUpperCase(), row.status?.trim() || null);
  }
  return result;
}

export async function lookupAgreementByPlate(raw: string, opts?: { fresh?: boolean }): Promise<AgreementLookup> {
  const plate = parseVehiclePlate(raw);
  if (!plate) return { kind: 'none' };
  const down = unavailable();
  if (down) return down;
  const active = pending.get(plate);
  if (active) return active;
  const cached = cache.get(plate);
  if (!opts?.fresh && cached && cached.until > Date.now()) return cached.result;
  const task = lookupAgreementsByPlates([plate]).then(matches => {
    const result = matches.get(plate) ?? { kind: 'none' } as const;
    cache.delete(plate);
    if (cache.size >= 500) cache.delete(cache.keys().next().value!);
    cache.set(plate, { result, until: Date.now() + (result.kind === 'found' ? 60000 : 30000) });
    return result;
  }).catch(() => unreachable).finally(() => pending.delete(plate));
  pending.set(plate, task);
  return task;
}
