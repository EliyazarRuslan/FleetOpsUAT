import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  schema: vi.fn(async () => true),
  rows: [] as Record<string, unknown>[],
  queries: [] as Record<string, unknown>[],
}));

vi.mock('@/lib/db', () => {
  class Request {
    inputs: Record<string, unknown> = {};
    input(name: string, _t: unknown, v: unknown) { this.inputs[name] = v; return this; }
    async query() {
      m.queries.push(this.inputs);
      return { recordset: m.rows.filter((r) => r.section_key === this.inputs.section_key && r.voucher_id === this.inputs.voucher_id) };
    }
  }
  return { getReadPool: vi.fn(async () => ({ request: () => new Request() })), sql: { Int: 'Int', NVarChar: () => 'NVarChar' } };
});
vi.mock('@/server/vehicleCondition/schema', () => ({ hasVehicleConditionSchema: m.schema }));

import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { hasReadings, stagesMissingReadings } from './stageSignGate';

const rental = getVoucherTemplate('rental-st-passenger');
const SIG = (slotKey: string) => ({ slotKey, name: 'Tan', url: '/uploads/s.png', signedAt: '2026-11-16T00:00:00.000Z' });
const row = (section_key: string, extra: Record<string, unknown> = {}) =>
  ({ id: `c-${section_key}`, voucher_id: 7, section_key, odometer_km: 1200, fuel_eighths: 4, battery_pct: null, ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  m.schema.mockResolvedValue(true);
  m.rows = [];
  m.queries = [];
});

describe('hasReadings', () => {
  it('needs an odometer and a fuel level or an EV battery %', () => {
    expect(hasReadings(null)).toBe(false);
    expect(hasReadings({ id: 'c', odometer_km: null, fuel_eighths: 4, battery_pct: null })).toBe(false);
    expect(hasReadings({ id: 'c', odometer_km: 10, fuel_eighths: null, battery_pct: null })).toBe(false);
    expect(hasReadings({ id: 'c', odometer_km: 10, fuel_eighths: 0, battery_pct: null })).toBe(true);
    expect(hasReadings({ id: 'c', odometer_km: 0, fuel_eighths: null, battery_pct: 80 })).toBe(true);
  });
});

describe('stagesMissingReadings (issue time)', () => {
  it('names each signed condition stage without readings, in template order', async () => {
    m.rows = [row('open'), row('close', { odometer_km: null })];
    expect(await stagesMissingReadings(rental, 7, [SIG('open-hirer'), SIG('close-hirer')])).toEqual(['Close rental']);
  });

  it('a stage with no condition row at all is missing; unsigned stages are not asked about', async () => {
    expect(await stagesMissingReadings(rental, 7, [SIG('open-hirer')])).toEqual(['Open rental']);
    expect(m.queries.map((q) => q.section_key)).toEqual(['open']);
  });

  it('empty when every signed stage has its readings', async () => {
    m.rows = [row('open'), row('close', { fuel_eighths: null, battery_pct: 55 })];
    expect(await stagesMissingReadings(rental, 7, [SIG('open-hirer'), SIG('close-hirer')])).toEqual([]);
  });

  it('empty without the condition schema, and without a DB read when nothing is signed', async () => {
    expect(await stagesMissingReadings(rental, 7, [])).toEqual([]);
    expect(m.schema).not.toHaveBeenCalled();
    m.schema.mockResolvedValue(false);
    expect(await stagesMissingReadings(rental, 7, [SIG('open-hirer')])).toEqual([]);
    expect(m.queries).toEqual([]);
  });
});
