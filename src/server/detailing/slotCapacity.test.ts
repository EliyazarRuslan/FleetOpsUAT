import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const m = vi.hoisted(() => ({ getPool: vi.fn(), getReadPool: vi.fn() }));

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  getReadPool: m.getReadPool,
  sql: { VarChar: () => 'VarChar', Int: 'Int' },
}));

import {
  getEffectiveSlotLimits,
  invalidateSlotCapacityCache,
  isCapacitySlot,
  setSlotCapacity,
} from './slotCapacity';

const DEFAULTS = { '0930': 9, '1130': 9, '1330': 7 };

/** Pool whose every query resolves to `rows` (and records the SQL text). */
function makePool(rows: unknown[] = [], onQuery?: (q: string) => void) {
  return {
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async (q: string) => { onQuery?.(q); return { recordset: rows }; }),
      };
      return c;
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  invalidateSlotCapacityCache();
});

afterEach(() => {
  invalidateSlotCapacityCache();
});

describe('isCapacitySlot', () => {
  it('accepts timed lanes only', () => {
    expect(isCapacitySlot('0930')).toBe(true);
    expect(isCapacitySlot('1330')).toBe(true);
    expect(isCapacitySlot('WAITLIST')).toBe(false);
    expect(isCapacitySlot('RETURNS')).toBe(false);
    expect(isCapacitySlot('nope')).toBe(false);
  });

  it('rejects the untimed rail lanes, so Traffic cannot give them a capacity', () => {
    expect(isCapacitySlot('TEST_DRIVE')).toBe(false);
  });
});

describe('getEffectiveSlotLimits', () => {
  it('overlays the stored rows on the SLOT_LIMITS defaults', async () => {
    m.getPool.mockResolvedValue(makePool());
    m.getReadPool.mockResolvedValue(makePool([{ slot_key: '0930', capacity: 12 }]));

    expect(await getEffectiveSlotLimits()).toEqual({ ...DEFAULTS, '0930': 12 });
  });

  it('ignores rows with a non-positive or non-integer capacity', async () => {
    m.getPool.mockResolvedValue(makePool());
    m.getReadPool.mockResolvedValue(makePool([
      { slot_key: '0930', capacity: 0 },
      { slot_key: '1130', capacity: 4.5 },
      { slot_key: '1330', capacity: 5 },
    ]));

    expect(await getEffectiveSlotLimits()).toEqual({ ...DEFAULTS, '1330': 5 });
  });

  it('creates the table and seeds the defaults on first read', async () => {
    const queries: string[] = [];
    m.getPool.mockResolvedValue(makePool([], (q) => queries.push(q)));
    m.getReadPool.mockResolvedValue(makePool());

    // Ensure/seed run once per process, so this needs a pristine module.
    vi.resetModules();
    const fresh = await import('./slotCapacity');
    await fresh.getEffectiveSlotLimits();

    expect(queries.some((q) => q.includes('CREATE TABLE fc_slot_capacity'))).toBe(true);
    expect(queries.filter((q) => q.includes('INSERT INTO fc_slot_capacity'))).toHaveLength(
      Object.keys(DEFAULTS).length,
    );
  });

  it('never yields a limit for an untimed lane', async () => {
    m.getPool.mockResolvedValue(makePool());
    m.getReadPool.mockResolvedValue(makePool([{ slot_key: '0930', capacity: 12 }]));

    const limits = await getEffectiveSlotLimits();
    for (const lane of ['RETURNS', 'TEST_DRIVE', 'WAITLIST', 'BREAKDOWN']) {
      expect(limits[lane]).toBeUndefined();
    }
  });

  it('falls back to the defaults when the table is unreadable', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getPool.mockResolvedValue(makePool());
    m.getReadPool.mockRejectedValue(new Error('Invalid object name'));

    expect(await getEffectiveSlotLimits()).toEqual(DEFAULTS);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('serves the cached map on the next read, and re-reads after a write', async () => {
    m.getPool.mockResolvedValue(makePool());
    m.getReadPool.mockResolvedValue(makePool([{ slot_key: '0930', capacity: 12 }]));

    await getEffectiveSlotLimits();
    await getEffectiveSlotLimits();
    expect(m.getReadPool).toHaveBeenCalledTimes(1);

    await setSlotCapacity('0930', 4);
    m.getReadPool.mockResolvedValue(makePool([{ slot_key: '0930', capacity: 4 }]));
    expect((await getEffectiveSlotLimits())['0930']).toBe(4);
    expect(m.getReadPool).toHaveBeenCalledTimes(2);
  });
});

describe('setSlotCapacity', () => {
  it('upserts the row', async () => {
    const queries: string[] = [];
    m.getPool.mockResolvedValue(makePool([], (q) => queries.push(q)));

    await setSlotCapacity('1130', 6);

    const upsert = queries.find((q) => q.includes('UPDATE fc_slot_capacity'));
    expect(upsert).toBeDefined();
    expect(upsert).toContain('IF @@ROWCOUNT = 0');
    expect(upsert).toContain('INSERT INTO fc_slot_capacity');
  });
});
