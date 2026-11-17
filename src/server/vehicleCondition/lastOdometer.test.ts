import { describe, expect, it, vi } from 'vitest';
import { loadLastOdometers, withLastOdometers } from './lastOdometer';
import type { SectionPrefill } from './prefill';

function fakePool(rows: Record<string, unknown>[], fail = false) {
  const calls: { sql: string; inputs: Record<string, unknown> }[] = [];
  const pool = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input(name: string, _t: unknown, v: unknown) { inputs[name] = v; return req; },
        query: async (q: string) => {
          if (fail) throw new Error('boom');
          calls.push({ sql: q, inputs });
          return { recordset: rows };
        },
      };
      return req;
    },
  };
  return { pool: pool as never, calls };
}

const section = (over: Partial<SectionPrefill> = {}): SectionPrefill => ({
  sectionKey: 'open', role: 'CHECK_OUT', vehicle: 'PRIMARY', vehicleNumber: 'SNB 4821k', vehicleModel: null,
  diagramType: 'CAR', chassisNo: null, agreementNo: null, customerEmail: null, readings: null, ...over,
});

describe('loadLastOdometers', () => {
  it('returns the newest odometer per plate, plates bound as parameters', async () => {
    const { pool, calls } = fakePool([{ plate: 'SNB4821K', odometer_km: 41200, captured_at: new Date('2026-11-12T02:00:00Z') }]);
    const out = await loadLastOdometers(pool, ['snb 4821k', 'SNB4821K', '']);
    expect(out.get('SNB4821K')).toEqual({ odometerKm: 41200, capturedAt: '2026-11-12T02:00:00.000Z' });
    expect(calls).toHaveLength(1);
    expect(calls[0].inputs).toEqual({ p0: 'SNB4821K' });
    expect(calls[0].sql).not.toContain('SNB4821K');
  });

  it('no plates: no query', async () => {
    const { pool, calls } = fakePool([]);
    expect((await loadLastOdometers(pool, [])).size).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('a failed lookup reads as nothing known, and is logged', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await loadLastOdometers(fakePool([], true).pool, ['A1'])).size).toBe(0);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe('withLastOdometers', () => {
  const known = new Map([['SNB4821K', { odometerKm: 41200, capturedAt: '2026-11-12T02:00:00.000Z' }]]);

  it('a check-out section gets its vehicle’s last odometer', () => {
    expect(withLastOdometers([section()], known)[0].lastOdometer).toEqual({ odometerKm: 41200, capturedAt: '2026-11-12T02:00:00.000Z' });
  });

  it('a check-in never does — the car has been driven since', () => {
    expect(withLastOdometers([section({ role: 'CHECK_IN' })], known)[0].lastOdometer).toBeNull();
  });

  it('unknown plate or no plate: null', () => {
    expect(withLastOdometers([section({ vehicleNumber: 'ZZ1' }), section({ vehicleNumber: null })], known).map((s) => s.lastOdometer)).toEqual([null, null]);
  });
});
