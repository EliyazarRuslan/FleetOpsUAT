import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  hasSchema: vi.fn(), hasPreopen: vi.fn(), rows: [] as Record<string, unknown>[], queue: [] as Record<string, unknown>[][],
  calls: [] as { sql: string; inputs: Record<string, unknown> }[],
}));
vi.mock('@/server/vehicleCondition/schema', () => ({ hasVehicleConditionSchema: m.hasSchema }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.hasPreopen }));
vi.mock('@/lib/db', () => ({
  getReadPool: async () => ({
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(n: string, _t: unknown, v: unknown) { inputs[n] = v; return r; },
        query: async (q: string) => { m.calls.push({ sql: q, inputs }); return { recordset: m.queue.shift() ?? m.rows }; },
      };
      return r;
    },
  }),
  sql: { Int: 'Int', NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', DateTime2: 'DateTime2' },
}));

import { conditionDetail, conditionSource } from './condition';
import { SOURCES } from './index';

const ROW = {
  id: '6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60', voucher_id: 42, voucher_type: 'ccr-st-rental-commercial', section_key: 'close',
  role: 'CHECK_IN', vehicle_number: 'SNB4821K', agreement_no: 'AG-1', captured_at: new Date('2026-10-20T03:00:00Z'),
  inspector_name: 'Ravi Kumar', locked_at: new Date('2026-10-20T03:10:00Z'), sent_at: null,
  energy: 'FUEL', fuel_eighths: 4, odometer_km: 51412, b_energy: 'FUEL', b_fuel_eighths: 6, b_odometer_km: 51000,
  new_minor: 1, new_major: 1, pre_existing: 3, resolved: 0,
};
const range = { from: new Date('2026-10-01T00:00:00Z'), to: new Date('2026-10-31T00:00:00Z') };
const ref = { vehicleNumber: 'snb 4821k', vehicleId: null };

beforeEach(() => {
  m.calls.length = 0;
  m.rows = [ROW];
  m.queue = [];
  m.hasSchema.mockResolvedValue(true);
  m.hasPreopen.mockReset();
  m.hasPreopen.mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe('conditionDetail', () => {
  it.each([
    [{ newMarks: { minor: 1, major: 1 }, fuelShortfallEighths: 2, kmDriven: 412 }, '2 new (1 major) · fuel −2/8 · 412 km'],
    [{ newMarks: { minor: 2, major: 0 }, fuelShortfallEighths: null, kmDriven: null }, '2 new'],
    [{ newMarks: { minor: 0, major: 0 }, fuelShortfallEighths: -1, kmDriven: 1500 }, 'No new damage · fuel +1/8 · 1,500 km'],
    [{ newMarks: { minor: 0, major: 0 }, fuelShortfallEighths: 0, kmDriven: null }, 'No new damage'],
  ])('%j → %s', (input, out) => expect(conditionDetail(input)).toBe(out));
});

describe('conditionSource', () => {
  it('is registered under the condition type', () => {
    expect(SOURCES.condition).toBe(conditionSource);
  });

  it('maps a capture to a timeline row with a vehicle-checks link', async () => {
    const events = await conditionSource.fetch(ref, range);
    expect(events).toEqual([{
      id: `condition:${ROW.id}`,
      at: '2026-10-20T03:00:00.000Z',
      type: 'condition',
      title: 'Check-in',
      actor: 'Ravi Kumar',
      detail: '2 new (1 major) · fuel −2/8 · 412 km',
      link: `/vehicle-checks?id=${ROW.id}`,
      meta: { Agreement: 'AG-1', 'Pre-existing': '3', Locked: 'Yes' },
    }]);
  });

  it('binds the normalised plate and the window, one query', async () => {
    await conditionSource.fetch(ref, range);
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0].inputs).toEqual({ plate: 'SNB4821K', from: range.from, to: range.to });
    expect(m.calls[0].sql).toContain('c.vehicle_number = @plate AND c.captured_at >= @from AND c.captured_at < @to');
  });

  it.each([['CHECK_OUT', 'Check-out'], ['CHECKLIST', 'Checklist']])('%s title', async (role, title) => {
    m.rows = [{ ...ROW, role }];
    expect((await conditionSource.fetch(ref, range))[0].title).toBe(title);
  });

  it('drops undated rows', async () => {
    m.rows = [{ ...ROW, captured_at: null }];
    expect(await conditionSource.fetch(ref, range)).toEqual([]);
  });

  it('contributes nothing before the schema exists', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect(await conditionSource.fetch(ref, range)).toEqual([]);
    expect(await conditionSource.stats(ref)).toEqual({ count: 0, earliest: null });
    expect(m.calls).toHaveLength(0);
  });

  it('stats: count + earliest for the plate', async () => {
    m.rows = [{ total: 4, earliest: new Date('2026-01-02T00:00:00Z') }];
    expect(await conditionSource.stats(ref)).toEqual({ count: 4, earliest: '2026-01-02T00:00:00.000Z' });
    expect(m.calls[0].inputs).toEqual({ plate: 'SNB4821K' });
  });
});

describe('conditionSource — pre-open QC', () => {
  const PREOPEN_ROW = { ...ROW, role: 'CHECKLIST', voucher_type: 'pre-open-check', section_key: 'bodywork' };
  const EVENT = {
    event_id: '9', check_id: 'chk-1', ref: 'POC-2026-00003', kind: 'QC_PASS', from_value: 'READY_FOR_QC', to_value: 'QC_PASSED',
    note: 'Lim Wei', actor_name: 'Lim Wei', at: new Date('2026-10-21T01:00:00Z'),
  };

  it('flag off: a pre-open checklist keeps the Checklist title, one query, no pre-open probe', async () => {
    m.rows = [PREOPEN_ROW];
    const events = await conditionSource.fetch(ref, range);
    expect(events.map((e) => e.title)).toEqual(['Checklist']);
    expect(m.calls).toHaveLength(1);
    expect(m.hasPreopen).not.toHaveBeenCalled();
  });

  it('flag off: stats unchanged, one query', async () => {
    m.rows = [{ total: 4, earliest: new Date('2026-01-02T00:00:00Z') }];
    expect(await conditionSource.stats(ref)).toEqual({ count: 4, earliest: '2026-01-02T00:00:00.000Z' });
    expect(m.calls).toHaveLength(1);
    expect(m.hasPreopen).not.toHaveBeenCalled();
  });

  describe('flag on', () => {
    beforeEach(() => vi.stubEnv('PREOPEN_QC_ENABLED', 'true'));

    it('retitles pre-open checklists only and appends the pre-open events', async () => {
      m.queue = [[PREOPEN_ROW, { ...ROW, role: 'CHECKLIST' }], [EVENT]];
      const events = await conditionSource.fetch(ref, range);
      expect(events.map((e) => [e.id, e.title])).toEqual([
        [`condition:${ROW.id}`, 'Pre-open check'],
        [`condition:${ROW.id}`, 'Checklist'],
        ['preopen:chk-1:9', 'Pre-open QC passed'],
      ]);
      expect(m.calls[1].sql).toContain('FROM fc_preopen_events e');
      expect(m.calls[1].inputs).toEqual({ plate: 'SNB4821K', from: range.from, to: range.to });
    });

    it('schema absent: pre-open checklists still retitled, no event read', async () => {
      m.hasPreopen.mockResolvedValue(false);
      m.rows = [PREOPEN_ROW];
      const events = await conditionSource.fetch(ref, range);
      expect(events.map((e) => e.title)).toEqual(['Pre-open check']);
      expect(m.calls).toHaveLength(1);
    });

    it('stats add the pre-open events and keep the earliest of both', async () => {
      m.queue = [[{ total: 4, earliest: new Date('2026-05-01T00:00:00Z') }], [{ total: 3, earliest: new Date('2026-03-01T00:00:00Z') }]];
      expect(await conditionSource.stats(ref)).toEqual({ count: 7, earliest: '2026-03-01T00:00:00.000Z' });
      expect(m.calls[1].inputs).toEqual({ plate: 'SNB4821K' });
    });

    it('schema absent: stats unchanged', async () => {
      m.hasPreopen.mockResolvedValue(false);
      m.rows = [{ total: 4, earliest: new Date('2026-01-02T00:00:00Z') }];
      expect(await conditionSource.stats(ref)).toEqual({ count: 4, earliest: '2026-01-02T00:00:00.000Z' });
      expect(m.calls).toHaveLength(1);
    });
  });
});
