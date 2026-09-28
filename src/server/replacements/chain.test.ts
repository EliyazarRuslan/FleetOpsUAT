import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/db', () => ({
  sql: { NVarChar: (n: number) => `NVarChar(${n})` },
}));

import {
  getChainSummaries, resolveRootVehicle, MAX_CHAIN_SUMMARY_ROOTS,
  getOpenCoversOf, resolveRoot, releaseCoverForRoot, reconcileCoverRow, getCoverLoads,
} from './chain';

/**
 * Pool stub. `queries` records every SQL string + bound inputs so a test can
 * assert the batched read really is one round trip.
 */
function makePool(recordsets: unknown[][]) {
  const queries: Array<{ sql: string; inputs: Record<string, unknown> }> = [];
  let call = 0;
  const pool = {
    request: vi.fn(() => {
      const inputs: Record<string, unknown> = {};
      const c = {
        input: vi.fn((name: string, _type: unknown, value: unknown) => {
          inputs[name] = value;
          return c;
        }),
        query: vi.fn(async (sqlText: string) => {
          queries.push({ sql: sqlText, inputs });
          return { recordset: recordsets[call++] ?? [] };
        }),
      };
      return c;
    }),
  };
  return { pool, queries };
}

const DAY = 86_400_000;
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toISOString();

/** A → B (5d, released) → C (2d, released) → D (active) chain for root SGA1A. */
function multiHopRows() {
  return [
    {
      id: 1, root_vehicle: 'SGA1A', covering_vehicle: 'SGB2B', replaced_vehicle: null,
      reason: 'BREAKDOWN', source: 'POOL', breakdown_case_id: 'bd-1',
      assigned_at: iso(12), released_at: iso(7),
    },
    {
      id: 2, root_vehicle: 'SGA1A', covering_vehicle: 'SGC3C', replaced_vehicle: 'SGB2B',
      reason: 'ACCIDENT', source: 'POOL', breakdown_case_id: null,
      assigned_at: iso(7), released_at: iso(5),
    },
    {
      id: 3, root_vehicle: 'SGA1A', covering_vehicle: 'SGD4D', replaced_vehicle: 'SGC3C',
      reason: 'OTHER: aircon fault', source: 'AVAILABILITY', breakdown_case_id: null,
      assigned_at: iso(5), released_at: null,
    },
  ];
}

beforeEach(() => vi.clearAllMocks());

describe('getChainSummaries', () => {
  it('builds an ordered multi-hop chain in a single query', async () => {
    const { pool, queries } = makePool([multiHopRows()]);

    const summaries = await getChainSummaries(pool as never, ['SGA1A']);

    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toContain('IN (@r0)');
    expect(queries[0].inputs).toEqual({ r0: 'SGA1A' });

    const chain = summaries.get('SGA1A')!;
    expect(chain.hopCount).toBe(3);
    expect(chain.hops.map((h) => h.coveringVehicle)).toEqual(['SGB2B', 'SGC3C', 'SGD4D']);
    expect(chain.hops.map((h) => h.replacedVehicle)).toEqual([null, 'SGB2B', 'SGC3C']);
  });

  it('issues one query for a page of roots, not one per root', async () => {
    const { pool, queries } = makePool([multiHopRows()]);

    await getChainSummaries(pool as never, ['SGA1A', 'SGE5E', 'SGF6F']);

    expect(queries).toHaveLength(1);
    expect(queries[0].sql).toContain('IN (@r0,@r1,@r2)');
  });

  it('marks the released hops and tracks the active cover', async () => {
    const { pool } = makePool([multiHopRows()]);

    const chain = (await getChainSummaries(pool as never, ['SGA1A'])).get('SGA1A')!;

    expect(chain.hops.map((h) => h.isActive)).toEqual([false, false, true]);
    expect(chain.currentCover).toBe('SGD4D');
    expect(chain.hops[0].days).toBe(5);
    expect(chain.hops[1].days).toBe(2);
    // The active hop still accrues days, so the total keeps climbing.
    expect(chain.totalDaysCovered).toBe(12);
  });

  it('counts days on the Singapore calendar, not by elapsed hours', async () => {
    // 01:00 SGT to 17:00 SGT on the same SGT date: 16 hours elapsed, which
    // naive ms-rounding would call a full day, but it is zero days of cover.
    const sameSgDay = [{
      ...multiHopRows()[0],
      assigned_at: '2026-01-05T17:00:00Z',
      released_at: '2026-01-06T09:00:00Z',
    }];
    const { pool } = makePool([sameSgDay]);

    const chain = (await getChainSummaries(pool as never, ['SGA1A'])).get('SGA1A')!;

    expect(chain.hops[0].days).toBe(0);
    expect(chain.totalDaysCovered).toBe(0);
  });

  it('reports unknown rather than zero days when assigned_at is missing', async () => {
    const sparse = [{ ...multiHopRows()[0], assigned_at: null, released_at: null }];
    const { pool } = makePool([sparse]);

    const chain = (await getChainSummaries(pool as never, ['SGA1A'])).get('SGA1A')!;

    expect(chain.hops[0].days).toBeNull();
    expect(chain.hops[0].assignedAt).toBeNull();
    // A missing figure must not inflate the root's time off contract.
    expect(chain.totalDaysCovered).toBe(0);
  });

  it('leaves currentCover null when every hop is released', async () => {
    const rows = multiHopRows().map((r) => ({ ...r, released_at: r.released_at ?? iso(1) }));
    const { pool } = makePool([rows]);

    const chain = (await getChainSummaries(pool as never, ['SGA1A'])).get('SGA1A')!;

    expect(chain.currentCover).toBeNull();
    expect(chain.hops.every((h) => !h.isActive)).toBe(true);
  });

  it('parses the reason encoding and keeps legacy values readable', async () => {
    const rows = [
      { ...multiHopRows()[0], reason: null },
      { ...multiHopRows()[1], reason: 'SWAP' },
      { ...multiHopRows()[2], reason: 'OTHER: aircon fault' },
    ];
    const { pool } = makePool([rows]);

    const hops = (await getChainSummaries(pool as never, ['SGA1A'])).get('SGA1A')!.hops;

    expect(hops[0].reasonCode).toBeNull();
    expect(hops[0].reasonLabel).toBe('—');
    // Retired code — surfaced as written rather than rewritten.
    expect(hops[1].reasonCode).toBeNull();
    expect(hops[1].reasonLabel).toBe('SWAP');
    expect(hops[2].reasonCode).toBe('OTHER');
    expect(hops[2].reasonNote).toBe('aircon fault');
    expect(hops[2].breakdownCaseId).toBeNull();
    expect(hops[0].breakdownCaseId).toBe('bd-1');
  });

  it('groups rows by root and omits roots with no events', async () => {
    const rows = [
      ...multiHopRows(),
      {
        id: 9, root_vehicle: 'SGE5E', covering_vehicle: 'SGZ9Z', replaced_vehicle: null,
        reason: 'SERVICING', source: 'POOL', breakdown_case_id: null,
        assigned_at: iso(3), released_at: null,
      },
    ];
    const { pool } = makePool([rows]);

    const summaries = await getChainSummaries(pool as never, ['SGA1A', 'SGE5E', 'SGF6F']);

    expect(summaries.get('SGA1A')!.hopCount).toBe(3);
    expect(summaries.get('SGE5E')!.hopCount).toBe(1);
    expect(summaries.has('SGF6F')).toBe(false);
  });

  it('drops a degenerate row where a vehicle covers itself', async () => {
    const rows = [
      { ...multiHopRows()[0], id: 5, covering_vehicle: 'SGA1A', replaced_vehicle: null },
      multiHopRows()[2],
    ];
    const { pool } = makePool([rows]);

    const chain = (await getChainSummaries(pool as never, ['SGA1A'])).get('SGA1A')!;

    expect(chain.hopCount).toBe(1);
    expect(chain.hops[0].coveringVehicle).toBe('SGD4D');
  });

  it('normalises, dedupes and caps the requested roots', async () => {
    const { pool, queries } = makePool([[]]);

    await getChainSummaries(pool as never, [' sga1a ', 'SGA1A', '', '   ']);

    expect(queries[0].inputs).toEqual({ r0: 'SGA1A' });
  });

  it('caps a runaway root list instead of building an unbounded query', async () => {
    const { pool, queries } = makePool([[]]);
    const many = Array.from({ length: MAX_CHAIN_SUMMARY_ROOTS + 25 }, (_, i) => `SG${i}X`);

    await getChainSummaries(pool as never, many);

    expect(Object.keys(queries[0].inputs)).toHaveLength(MAX_CHAIN_SUMMARY_ROOTS);
  });

  it('skips the database entirely when there is nothing to look up', async () => {
    const { pool, queries } = makePool([[]]);

    const summaries = await getChainSummaries(pool as never, []);

    expect(summaries.size).toBe(0);
    expect(queries).toHaveLength(0);
    expect(pool.request).not.toHaveBeenCalled();
  });
});

describe('resolveRootVehicle', () => {
  // Each hop reads open events first, then the legacy pool pointer.
  it('walks the pool pointers up to the contract vehicle', async () => {
    // C points at B, B points at A, A points at nothing.
    const { pool } = makePool([
      [], [{ replacement_for: 'SGB2B' }],
      [], [{ replacement_for: 'SGA1A' }],
      [], [],
    ]);

    expect(await resolveRootVehicle(pool as never, 'SGC3C')).toBe('SGA1A');
  });

  it('returns the target itself when it covers nobody', async () => {
    const { pool } = makePool([[], []]);

    expect(await resolveRootVehicle(pool as never, 'sga1a')).toBe('SGA1A');
  });

  it('stops on a cycle instead of looping forever', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    // A → B → A: the second hop points back at a vehicle already seen.
    const { pool, queries } = makePool([
      [], [{ replacement_for: 'SGB2B' }],
      [], [{ replacement_for: 'SGA1A' }],
    ]);

    const root = await resolveRootVehicle(pool as never, 'SGA1A');

    expect(root).toBe('SGB2B');
    expect(queries).toHaveLength(4);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('cycle detected'));
    spy.mockRestore();
  });

  it('resolves an ambiguous multi-root cover to its primary root', async () => {
    const { pool } = makePool([[
      { id: 1, root_vehicle: 'SGA1A', assigned_at: iso(3) },
      { id: 2, root_vehicle: 'SGB2B', assigned_at: iso(1) },
    ]]);
    expect(await resolveRootVehicle(pool as never, 'SGZ9Z')).toBe('SGA1A');
  });
});

describe('getOpenCoversOf', () => {
  it('returns open roots for a cover, oldest first', async () => {
    const { pool, queries } = makePool([[
      { id: 7, root_vehicle: 'SGA1A', assigned_at: iso(5) },
      { id: 9, root_vehicle: 'SGB2B', assigned_at: iso(2) },
    ]]);
    const open = await getOpenCoversOf(pool as never, ' sgz9z ');
    expect(queries[0].inputs).toEqual({ cover: 'SGZ9Z' });
    expect(queries[0].sql).toContain('released_at IS NULL');
    expect(open.map((o) => o.rootVehicle)).toEqual(['SGA1A', 'SGB2B']);
  });
});

describe('resolveRoot', () => {
  it('is the target itself when it covers nothing (events and pool empty)', async () => {
    const { pool } = makePool([[], []]);
    expect(await resolveRoot(pool as never, 'SGA1A')).toEqual({ kind: 'root', root: 'SGA1A' });
  });

  it('walks one open event up to the contract vehicle', async () => {
    const { pool } = makePool([
      [{ id: 1, root_vehicle: 'SGA1A', assigned_at: iso(1) }],
      [], [],
    ]);
    expect(await resolveRoot(pool as never, 'SGZ9Z')).toEqual({ kind: 'root', root: 'SGA1A' });
  });

  it('falls back to the pool column when no events exist', async () => {
    const { pool } = makePool([
      [], [{ replacement_for: 'SGA1A' }],
      [], [],
    ]);
    expect(await resolveRoot(pool as never, 'SGZ9Z')).toEqual({ kind: 'root', root: 'SGA1A' });
  });

  it('is ambiguous when the target covers several roots', async () => {
    const { pool } = makePool([[
      { id: 1, root_vehicle: 'SGA1A', assigned_at: iso(3) },
      { id: 2, root_vehicle: 'SGB2B', assigned_at: iso(1) },
    ]]);
    expect(await resolveRoot(pool as never, 'SGZ9Z')).toEqual({ kind: 'ambiguous', roots: ['SGA1A', 'SGB2B'] });
  });

  it('stops on a cycle', async () => {
    const { pool } = makePool([
      [{ id: 1, root_vehicle: 'SGB2B', assigned_at: iso(1) }],
      [{ id: 2, root_vehicle: 'SGA1A', assigned_at: iso(1) }],
    ]);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await resolveRoot(pool as never, 'SGA1A')).toEqual({ kind: 'root', root: 'SGB2B' });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('releaseCoverForRoot', () => {
  it('closes one event and repoints the primary when other roots remain', async () => {
    // q0: close event; q1: remaining open covers; q2 (reconcile): open covers again; q3: pool repoint; q4: availability mirror
    const { pool, queries } = makePool([
      [],
      [{ id: 9, root_vehicle: 'SGB2B', assigned_at: iso(2) }],
      [{ id: 9, root_vehicle: 'SGB2B', assigned_at: iso(2) }],
      [], [],
    ]);
    const result = await releaseCoverForRoot(pool as never, 'SGZ9Z', 'SGA1A', { releasedBy: 'u@x', releasedStatus: 'Available' });
    expect(result.remainingRoots).toEqual(['SGB2B']);
    expect(queries[0].sql).toMatch(/UPDATE fc_replacement_events[\s\S]*root_vehicle = @root/);
    expect(queries[0].inputs).toMatchObject({ cover: 'SGZ9Z', root: 'SGA1A', by: 'u@x', st: 'Available' });
    expect(queries[3].sql).toContain('UPDATE fc_replacement_pool');
    expect(queries[3].inputs).toMatchObject({ primary: 'SGB2B' });
    expect(queries[4].sql).toContain('UPDATE fc_vehicle_availability');
    expect(queries[4].inputs).toMatchObject({ info: 'Replacement for SGB2B' });
  });

  it('performs the full release when the last root closes', async () => {
    // q0: close; q1: remaining = none; then releasePreviousCover: q2 pool, q3 events, q4 availability
    const { pool, queries } = makePool([[], [], [], [], []]);
    const result = await releaseCoverForRoot(pool as never, 'SGZ9Z', 'SGA1A', { releasedBy: 'u@x', releasedStatus: 'Workshop' });
    expect(result.remainingRoots).toEqual([]);
    expect(queries[2].sql).toMatch(/UPDATE fc_replacement_pool[\s\S]*replacement_for = NULL/);
    expect(queries[2].inputs).toMatchObject({ st: 'Workshop' });
  });
});

describe('reconcileCoverRow', () => {
  it('re-derives primary and replacement_info from open events', async () => {
    const { pool, queries } = makePool([
      [{ id: 1, root_vehicle: 'SGA1A', assigned_at: iso(3) }, { id: 2, root_vehicle: 'SGB2B', assigned_at: iso(1) }],
      [], [],
    ]);
    await reconcileCoverRow(pool as never, 'SGZ9Z');
    expect(queries[1].inputs).toMatchObject({ primary: 'SGA1A' });
    expect(queries[2].inputs).toMatchObject({ info: 'Replacement for SGA1A, SGB2B' });
  });

  it('is a no-op when there are no open events', async () => {
    const { pool, queries } = makePool([[]]);
    await reconcileCoverRow(pool as never, 'SGZ9Z');
    expect(queries).toHaveLength(1);
  });
});

describe('getCoverLoads', () => {
  it('groups open events by cover in one query', async () => {
    const { pool, queries } = makePool([[
      { id: 1, covering_vehicle: 'SGZ9Z', root_vehicle: 'SGA1A', assigned_at: iso(3) },
      { id: 2, covering_vehicle: 'SGZ9Z', root_vehicle: 'SGB2B', assigned_at: iso(1) },
      { id: 3, covering_vehicle: 'SGY8Y', root_vehicle: 'SGC3C', assigned_at: iso(1) },
    ]]);
    const loads = await getCoverLoads(pool as never, ['sgz9z', 'SGY8Y', 'SGX7X']);
    expect(queries).toHaveLength(1);
    expect(loads.get('SGZ9Z')!.roots.map((r) => r.rootVehicle)).toEqual(['SGA1A', 'SGB2B']);
    expect(loads.get('SGZ9Z')!.roots[0].days).toBe(3);
    expect(loads.get('SGY8Y')!.roots).toHaveLength(1);
    expect(loads.has('SGX7X')).toBe(false);
  });
});
