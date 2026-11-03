import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ guardBooking: vi.fn(), rows: [] as unknown[], calls: [] as { sql: string; inputs: Record<string, unknown> }[], getReadPool: vi.fn() }));
vi.mock('./bookingHold', () => ({ guardBooking: m.guardBooking, BOOKING_CLEAR: { ok: true, hold: null, override: null } }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool, sql: { VarChar: () => 'VarChar' } }));

import { guardReplacementPlateChange } from './jobReplacementGuard';

const USER = { userId: 1, email: 'cce@x', role: 'cce' } as never;
const GUARD = { ok: true, hold: null, override: null };

beforeEach(() => {
  vi.clearAllMocks();
  m.calls.length = 0;
  m.rows = [{ replacement_vehicle: 'SOLD1A' }];
  m.guardBooking.mockResolvedValue(GUARD);
  m.getReadPool.mockResolvedValue({
    request: () => {
      const inputs: Record<string, unknown> = {};
      const r = {
        input(n: string, _t: unknown, v: unknown) { inputs[n] = v; return r; },
        query: async (q: string) => { m.calls.push({ sql: q, inputs }); return { recordset: m.rows }; },
      };
      return r;
    },
  });
  vi.stubEnv('ACCIDENT_SAS_ENABLED', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('guardReplacementPlateChange', () => {
  it('flag off: clear, no read, no guard', async () => {
    vi.stubEnv('ACCIDENT_SAS_ENABLED', '');
    expect(await guardReplacementPlateChange(USER, 'j1', 'SNEW2B', undefined)).toEqual(GUARD);
    expect(m.getReadPool).not.toHaveBeenCalled();
    expect(m.guardBooking).not.toHaveBeenCalled();
  });

  it('clearing the plate is never guarded', async () => {
    await guardReplacementPlateChange(USER, 'j1', '', undefined);
    expect(m.guardBooking).not.toHaveBeenCalled();
    expect(m.calls).toHaveLength(0);
  });

  it('re-saving the plate already on the job is not a new dispatch', async () => {
    m.rows = [{ replacement_vehicle: ' sold1a ' }];
    await guardReplacementPlateChange(USER, 'j1', 'SOLD1A', undefined);
    expect(m.guardBooking).not.toHaveBeenCalled();
    expect(m.calls[0].inputs).toEqual({ id: 'j1' });
  });

  it('a new or changed plate is guarded with the override from the body', async () => {
    const override = { reason: 'Manager approved, minor dent' };
    await guardReplacementPlateChange(USER, 'j1', 'SNEW2B', override);
    expect(m.guardBooking).toHaveBeenCalledWith(USER, ['SNEW2B'], override);
  });

  it('first plate on a job (none before) is guarded', async () => {
    m.rows = [{ replacement_vehicle: null }];
    await guardReplacementPlateChange(USER, 'j1', 'SNEW2B', undefined);
    expect(m.guardBooking).toHaveBeenCalledWith(USER, ['SNEW2B'], undefined);
  });
});
