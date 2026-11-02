import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecordedQuery, Responder } from '@/test/sqlRecorder';

const m = vi.hoisted(() => ({ getReadPool: vi.fn() }));
vi.mock('@/lib/db', async () => {
  const { sqlTypesMock } = await import('@/test/sqlRecorder');
  return { getReadPool: m.getReadPool, sql: sqlTypesMock() };
});

import { makeRecordingPool, inputOf } from '@/test/sqlRecorder';
import { searchVehicles } from './vehicles';
import type { SearchAccess } from './access';

const BOTH: SearchAccess = { fleetListing: true, vehicleHistory: true, vehicle: true, job: false, customer: false };
const FLEET_ONLY: SearchAccess = { ...BOTH, vehicleHistory: false };
const VH_ONLY: SearchAccess = { ...BOTH, fleetListing: false };
const NONE: SearchAccess = { ...BOTH, fleetListing: false, vehicleHistory: false, vehicle: false };

const isCanonical = (q: RecordedQuery) => /FROM vehicles\b/.test(q.text);
const isLegacy = (q: RecordedQuery) => /FROM fc_fleet_listing\b/.test(q.text);
const isContains = (q: RecordedQuery) => q.text.includes('@contains');

let queries: RecordedQuery[];
function withRows(responder: Responder) {
  const rec = makeRecordingPool(responder);
  queries = rec.queries;
  m.getReadPool.mockResolvedValue(rec.pool);
}

const row = (plate: string, rank: number, model: string | null = null, customer: string | null = null) =>
  ({ plate, model, customer_name: customer, match_rank: rank });

let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => { errSpy = vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { vi.clearAllMocks(); errSpy.mockRestore(); });

describe('searchVehicles', () => {
  it('ranks exact before prefix before contains', async () => {
    withRows((q) => {
      if (isContains(q)) return isLegacy(q) ? [row('XSBA1', 2, 'Van')] : [];
      return isCanonical(q) ? [row('SBA1A', 1, 'Hiace'), row('SBA1', 0, 'NV200')] : [];
    });
    const res = await searchVehicles('sba1', 5, BOTH);
    expect(res.hits.map((h) => [h.id, h.match])).toEqual([
      ['SBA1', 'exact'], ['SBA1A', 'prefix'], ['XSBA1', 'contains'],
    ]);
  });

  it('queries both masters for vehicle-history viewers and links to Vehicle History', async () => {
    withRows((q) => (isCanonical(q) && !isContains(q) ? [row('SBA1234X', 0, 'Hiace', 'ACME')] : []));
    const res = await searchVehicles('SBA 1234 X', 5, VH_ONLY);
    expect(queries.some(isCanonical)).toBe(true);
    expect(queries.some(isLegacy)).toBe(true);
    expect(res.hits[0]).toEqual({
      entity: 'vehicle', id: 'SBA1234X', primary: 'SBA1234X', secondary: ['Hiace', 'ACME'],
      href: '/vehicle-history?vehicle=SBA1234X', match: 'exact',
    });
  });

  it('fleet-listing-only users never read the canonical master and land on /fleet', async () => {
    withRows((q) => (isContains(q) ? [] : [row('SBA1', 0, null, 'ACME'), row('SBA2', 1, null, 'IDLE')]));
    const res = await searchVehicles('SBA', 5, FLEET_ONLY);
    expect(queries.some(isCanonical)).toBe(false);
    expect(res.hits.map((h) => h.href)).toEqual([
      '/fleet?tab=fleet-listing&q=SBA1',
      '/fleet?tab=idle-vehicle&q=SBA2',
    ]);
  });

  it('runs no SQL without a vehicle module', async () => {
    withRows(() => []);
    expect(await searchVehicles('SBA', 5, NONE)).toEqual({ hits: [], truncated: false });
    expect(queries).toHaveLength(0);
  });

  it('does not issue the contains phase for 2-character terms', async () => {
    withRows(() => []);
    await searchVehicles('SB', 5, BOTH);
    expect(queries).toHaveLength(2);
    expect(queries.some(isContains)).toBe(false);
  });

  it('does not issue the contains phase when the prefix phase filled take + 1', async () => {
    withRows((q) => (isCanonical(q) ? ['SBA1', 'SBA2', 'SBA3'].map((p) => row(p, 1)) : []));
    const res = await searchVehicles('SBA', 2, BOTH);
    expect(queries.some(isContains)).toBe(false);
    expect(res.hits).toHaveLength(2);
    expect(res.truncated).toBe(true);
  });

  it('excludes phase-A plates from the contains phase via parameters', async () => {
    withRows((q) => (!isContains(q) && isCanonical(q) ? [row('SBA1', 0)] : []));
    await searchVehicles('SBA1', 5, BOTH);
    const b = queries.filter(isContains);
    expect(b).toHaveLength(2);
    for (const q of b) {
      expect(q.text).toMatch(/NOT IN \(@ex0\)/);
      expect(inputOf(q, 'ex0')?.value).toBe('SBA1');
    }
  });

  it('binds NVarChar for vehicles, VarChar for fc_fleet_listing, Int for take', async () => {
    withRows(() => []);
    await searchVehicles('SBA1', 5, BOTH);
    const canon = queries.find((q) => isCanonical(q) && !isContains(q))!;
    const legacy = queries.find((q) => isLegacy(q) && !isContains(q))!;
    expect(inputOf(canon, 'prefix')).toEqual({ name: 'prefix', type: { type: 'NVarChar', length: 200 }, value: 'SBA1%' });
    expect(inputOf(canon, 'exact')?.type).toEqual({ type: 'NVarChar', length: 200 });
    expect(inputOf(legacy, 'prefix')?.type).toEqual({ type: 'VarChar', length: 200 });
    for (const q of queries) {
      expect(inputOf(q, 'take')?.type).toBe('Int');
      expect(q.text).toContain('TOP (@take)');
      expect(q.text).not.toMatch(/TOP\s*\(?\s*\d/);
    }
  });

  it('binds a 60-character term (and its escaped patterns) without truncation', async () => {
    withRows(() => []);
    await searchVehicles('_'.repeat(60), 5, BOTH);
    const canon = queries.filter(isCanonical);
    const prefix = inputOf(canon[0], 'prefix')!;
    const contains = inputOf(canon.find(isContains)!, 'contains')!;
    expect((prefix.value as string).length).toBe(181);
    expect((contains.value as string).length).toBe(182);
    for (const i of [prefix, contains, inputOf(canon[0], 'exact')!]) {
      expect(i.type).toEqual({ type: 'NVarChar', length: 200 });
      expect((i.value as string).length).toBeLessThanOrEqual(200);
    }
  });

  it('never puts user text in the SQL string', async () => {
    withRows(() => []);
    const probe = "x'; DROP TABLE vehicles--";
    await searchVehicles(probe, 5, BOTH);
    expect(queries.length).toBeGreaterThan(0);
    for (const q of queries) {
      expect(q.text).not.toContain("x'; DROP");
      expect(q.text).not.toContain('DROP');
    }
    expect(queries.some((q) => q.inputs.some((i) => String(i.value).includes("X';DROP")))).toBe(true);
  });

  it('keeps the other master when one rejects, and logs it', async () => {
    withRows((q) => {
      if (isCanonical(q)) throw new Error('canonical down');
      return isContains(q) ? [] : [row('SBA1', 0)];
    });
    const res = await searchVehicles('SBA1', 5, BOTH);
    expect(res.hits.map((h) => h.id)).toEqual(['SBA1']);
    expect(errSpy).toHaveBeenCalledWith('[search] vehicle canonical master failed:', expect.any(Error));
  });

  it('throws when every master fails', async () => {
    withRows(() => { throw new Error('down'); });
    await expect(searchVehicles('SBA1', 5, BOTH)).rejects.toThrow();
  });
});
