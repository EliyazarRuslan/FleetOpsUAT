import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ ready: vi.fn(), audit: vi.fn(async (..._args: unknown[]) => {}) }));
vi.mock('@/lib/db', () => ({ sql: { VarChar: () => 'vc', NVarChar: () => 'nv', Decimal: () => 'dec', Int: 'int', Bit: 'bit' } }));
vi.mock('./schema', () => ({ hasDamageBillingSchema: m.ready }));
vi.mock('@/server/audit', () => ({ logRowDiffAudit: m.audit }));

import { DEFAULT_RATES } from '@/lib/damageBilling/defaultRates';
import { listRates, missingRateCodes, seedMissingRates, updateRate } from './rates';

/** Pool stub: each request() records its inputs; `query` answers in call order. */
function pool(...answers: unknown[]) {
  const query = vi.fn();
  for (const a of answers) query.mockResolvedValueOnce(a);
  query.mockResolvedValue({ recordset: [], rowsAffected: [0] });
  const inputs: Record<string, unknown>[] = [];
  const executor = {
    request: () => {
      const bag: Record<string, unknown> = {};
      inputs.push(bag);
      const r = { input: (n: string, _t: unknown, v: unknown) => { bag[n] = v; return r; }, query };
      return r;
    },
  };
  return { executor: executor as unknown as Parameters<typeof listRates>[0], query, inputs };
}

const dbRow = (over: Record<string, unknown> = {}) => ({
  code: 'CLEANING', category: 'CLEANING', price_table: 'ANY', label: 'Cleaning', unit: 'FLAT',
  rate: null, band_min: null, band_max: null, active: true, sort: 170, ...over,
});
const actor = { userId: 7, email: 'ops@gb.com', fullName: 'Ops' };

beforeEach(() => {
  vi.clearAllMocks();
  m.ready.mockResolvedValue(true);
});

describe('listRates', () => {
  it('is not ready while the schema is missing (no rate query)', async () => {
    m.ready.mockResolvedValue(false);
    const p = pool();
    expect(await listRates(p.executor)).toEqual({ ready: false });
    expect(p.query).not.toHaveBeenCalled();
  });

  it('maps DB rows to RateRow (decimal → number, null rate kept, bands optional)', async () => {
    const p = pool({ recordset: [
      dbRow({ code: 'STICKER_BAND_1_2', category: 'STICKER', unit: 'BAND', rate: '50.00', band_min: 1, band_max: 2, sort: 100 }),
      dbRow({ active: false }),
    ] });
    const result = await listRates(p.executor);
    expect(result).toEqual({ ready: true, rates: [
      { code: 'STICKER_BAND_1_2', category: 'STICKER', priceTable: 'ANY', label: 'Cleaning', unit: 'BAND', rate: 50, bandMin: 1, bandMax: 2, sort: 100, active: true },
      { code: 'CLEANING', category: 'CLEANING', priceTable: 'ANY', label: 'Cleaning', unit: 'FLAT', rate: null, sort: 170, active: false },
    ] });
    expect(p.query.mock.calls[0][0]).toMatch(/ORDER BY sort, code/);
  });
});

describe('updateRate', () => {
  it('is not ready while the schema is missing', async () => {
    m.ready.mockResolvedValue(false);
    const p = pool();
    expect(await updateRate(p.executor, 'CLEANING', { rate: 40, active: true }, actor)).toEqual({ status: 'not_ready' });
    expect(p.query).not.toHaveBeenCalled();
  });

  it('unknown code → not_found', async () => {
    const p = pool({ recordset: [], rowsAffected: [0] });
    expect(await updateRate(p.executor, 'NOPE', { rate: 1, active: true }, actor)).toEqual({ status: 'not_found' });
    expect(m.audit).not.toHaveBeenCalled();
  });

  it('updates in one statement, returns the new row and audits old → new', async () => {
    const p = pool({ recordset: [{ ...dbRow({ rate: 40, label: 'Cleaning fee' }), old_rate: null, old_active: true, old_label: 'Cleaning' }], rowsAffected: [1] });
    const result = await updateRate(p.executor, 'CLEANING', { rate: 40, active: true, label: 'Cleaning fee' }, actor);
    expect(result).toEqual({ status: 'ok', rate: expect.objectContaining({ code: 'CLEANING', rate: 40, label: 'Cleaning fee' }) });
    expect(p.inputs[0]).toEqual({ code: 'CLEANING', rate: 40, active: true, label: 'Cleaning fee', userId: 7 });
    expect(p.query.mock.calls[0][0]).toMatch(/OUTPUT deleted\.rate AS old_rate/);
    expect(m.audit).toHaveBeenCalledWith(
      actor, 'settings', 'fc_damage_rates', 'CLEANING',
      { rate: 40, active: true, label: 'Cleaning fee' },
      { rate: null, active: true, label: 'Cleaning' },
      expect.objectContaining({ rate: expect.any(String), active: expect.any(String), label: expect.any(String) }),
    );
  });

  it('null rate = price needed; label omitted keeps the stored label', async () => {
    const p = pool({ recordset: [{ ...dbRow({ rate: null }), old_rate: 25, old_active: true, old_label: 'Cleaning' }], rowsAffected: [1] });
    await updateRate(p.executor, 'CLEANING', { rate: null, active: true }, actor);
    expect(p.inputs[0]).toMatchObject({ rate: null, label: null });
    expect(p.query.mock.calls[0][0]).toMatch(/COALESCE\(@label, label\)/);
    expect(m.audit.mock.calls[0][4]).toEqual({ rate: null, active: true });
  });

  it.each([-1, 1.234, 100000.01, Number.NaN])('refuses rate %s without touching the DB', async (rate) => {
    const p = pool();
    await expect(updateRate(p.executor, 'CLEANING', { rate, active: true }, actor)).rejects.toBeInstanceOf(RangeError);
    expect(p.query).not.toHaveBeenCalled();
  });
});

describe('missingRateCodes', () => {
  it('returns the default codes not yet stored, guarding a missing table', async () => {
    const p = pool({ recordset: [{ code: 'CLEANING' }, { code: 'BODY_SCRATCH_ASIAN' }] });
    const missing = await missingRateCodes(p.executor);
    expect(missing).toHaveLength(DEFAULT_RATES.length - 2);
    expect(missing).not.toContain('CLEANING');
    expect(p.query.mock.calls[0][0]).toContain("OBJECT_ID('fc_damage_rates') IS NULL");
  });
});

describe('seedMissingRates', () => {
  it('inserts only missing codes, each guarded so an existing row is never overwritten', async () => {
    const stored = DEFAULT_RATES.slice(2).map((r) => ({ code: r.code }));
    const p = pool({ recordset: stored }, { rowsAffected: [1] }, { rowsAffected: [0] });
    const inserted = await seedMissingRates(p.executor);
    expect(inserted).toEqual([DEFAULT_RATES[0].code]);
    const inserts = p.query.mock.calls.slice(1).map((c) => String(c[0]));
    expect(inserts).toHaveLength(2);
    for (const s of inserts) {
      expect(s).toMatch(/IF NOT EXISTS \(SELECT 1 FROM fc_damage_rates WHERE code = @code\)/);
      expect(s).not.toMatch(/\bUPDATE\b|\bMERGE\b/);
    }
    expect(p.inputs[1]).toMatchObject({ code: DEFAULT_RATES[0].code, rate: DEFAULT_RATES[0].rate, sort: DEFAULT_RATES[0].sort });
  });

  it('seeds band limits for sticker rows', async () => {
    const band = DEFAULT_RATES.find((r) => r.unit === 'BAND')!;
    const stored = DEFAULT_RATES.filter((r) => r.code !== band.code).map((r) => ({ code: r.code }));
    const p = pool({ recordset: stored }, { rowsAffected: [1] });
    expect(await seedMissingRates(p.executor)).toEqual([band.code]);
    expect(p.inputs[1]).toMatchObject({ bandMin: band.bandMin, bandMax: band.bandMax });
  });

  it('does nothing when every code exists', async () => {
    const p = pool({ recordset: DEFAULT_RATES.map((r) => ({ code: r.code })) });
    expect(await seedMissingRates(p.executor)).toEqual([]);
    expect(p.query).toHaveBeenCalledTimes(1);
  });
});
