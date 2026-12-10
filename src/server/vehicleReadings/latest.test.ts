import { describe, expect, it } from 'vitest';
import { listLatestReadings } from './latest';

function fakePool(rows: Record<string, unknown>[]) {
  const calls: { sql: string; inputs: Record<string, unknown> }[] = [];
  const pool = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      return {
        input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return this; },
        query: async (q: string) => { calls.push({ sql: q, inputs }); return { recordset: rows }; },
      };
    },
  };
  return { pool: pool as never, calls };
}

describe('listLatestReadings', () => {
  it('maps rows and never selects photo data', async () => {
    const { pool, calls } = fakePool([
      { role: 'USER', stage: 'START', visit_seq: 2, vehicle_no: ' SNB1234A ', odometer_km: '51234', energy: 'FUEL', fuel_eighths: 6, battery_pct: null, captured_at: new Date('2026-10-20T02:00:00Z') },
      { role: 'REPLACEMENT', stage: 'HANDOVER', visit_seq: null, odometer_km: 4100, energy: 'EV', fuel_eighths: null, battery_pct: 80, captured_at: '2026-10-20T03:00:00Z' },
    ]);
    const out = await listLatestReadings(pool, 'job-1', 2);
    expect(out).toEqual([
      { role: 'USER', checkpoint: 'START', visitSeq: 2, vehicleNo: 'SNB1234A', odometer: 51234, energy: 'FUEL', fuelEighths: 6, batteryPct: null, capturedAt: '2026-10-20T02:00:00.000Z' },
      { role: 'REPLACEMENT', checkpoint: 'HANDOVER', visitSeq: null, vehicleNo: null, odometer: 4100, energy: 'EV', fuelEighths: null, batteryPct: 80, capturedAt: '2026-10-20T03:00:00.000Z' },
    ]);
    expect(calls[0].inputs).toEqual({ job: 'job-1', seq: 2 });
    expect(calls[0].sql).toContain('PARTITION BY r.role, r.stage');
    expect(calls[0].sql).toContain('r.visit_seq IS NULL');
    // R1: the plate a reading was saved with, so a stage never takes another car's reading.
    expect(calls[0].sql).toMatch(/SELECT role, stage, visit_seq, vehicle_no,/);
    expect(calls[0].sql).toContain('r.vehicle_no');
    expect(calls[0].sql).not.toMatch(/photo|url/i);
  });

  it('passes a null visit for the whole job', async () => {
    const { pool, calls } = fakePool([]);
    expect(await listLatestReadings(pool, 'job-1', null)).toEqual([]);
    expect(calls[0].inputs.seq).toBeNull();
  });
});
