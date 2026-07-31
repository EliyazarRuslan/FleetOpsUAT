import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { TimeRange, VehicleRef } from '../types';

/**
 * The chain source is the only one that reads the same row from two sides, so
 * what is pinned here is direction: a root sees "who covered me", a cover sees
 * "who I covered", and a multi-hop chain names the successor on the way out.
 *
 * Also pinned: sparse legacy rows (reason, breakdown case and swap target all
 * arrived after the backfill) render as an em dash instead of throwing or
 * silently dropping the label.
 */

const m = vi.hoisted(() => ({ rows: null as unknown[] | null }));

vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => ({
    request: () => {
      const ctx = {
        input: () => ctx,
        // A missing fc_replacement_events yields NO recordset at all — the
        // OBJECT_ID branch never runs — which is what `rows: null` stands for.
        query: async () => (m.rows === null ? {} : { recordset: m.rows }),
      };
      return ctx;
    },
  })),
  sql: { NVarChar: () => 'NVarChar', DateTime2: 'DateTime2' },
}));

import { replacementChainSource } from './replacementChain';

const NOW = new Date('2026-07-30T02:00:00.000Z');
const RANGE: TimeRange = { from: new Date('2026-01-01T00:00:00.000Z'), to: new Date('2026-08-01T00:00:00.000Z') };

function ref(vehicleNumber: string): VehicleRef {
  return { vehicleNumber, vehicleId: 'veh_1' };
}

/** A hop row as the query returns it, successor column included. */
function hop(over: Record<string, unknown> = {}) {
  return {
    id: 1,
    root_vehicle: 'SGA1111A',
    covering_vehicle: 'SGB2222B',
    replaced_vehicle: null,
    reason: 'Breakdown',
    source: 'POOL',
    breakdown_case_id: 'BD-0007',
    assigned_at: new Date('2026-07-01T01:00:00.000Z'),
    assigned_by: 'CCE Lim',
    released_at: new Date('2026-07-11T01:00:00.000Z'),
    released_by: 'CCE Tan',
    released_status: 'Workshop',
    next_cover: null,
    ...over,
  };
}

/** Two hops on one root: B covers it, then C takes over and is still on it. */
function multiHop() {
  return [
    hop({ id: 2, covering_vehicle: 'SGC3333C', replaced_vehicle: 'SGB2222B', reason: 'Cover broke down', assigned_at: new Date('2026-07-11T01:00:00.000Z'), released_at: null, released_by: null, released_status: null, next_cover: null }),
    hop({ id: 1, next_cover: 'SGC3333C' }),
  ];
}

beforeEach(() => {
  m.rows = [];
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe('replacementChainSource.fetch — as ROOT', () => {
  it('names each cover on the way in and its successor on the way out', async () => {
    m.rows = multiHop();

    const events = await replacementChainSource.fetch(ref('SGA1111A'), RANGE);

    expect(events.map((e) => [e.id, e.title])).toEqual([
      ['replacement:2:root-assigned', 'Covered by SGC3333C'],
      ['replacement:1:root-assigned', 'Covered by SGB2222B'],
      ['replacement:1:root-released', 'SGB2222B released — replaced by SGC3333C'],
    ]);
  });

  it('emits no release event while the hop is still open', async () => {
    m.rows = [hop({ released_at: null })];
    const events = await replacementChainSource.fetch(ref('SGA1111A'), RANGE);
    expect(events).toHaveLength(1);
    expect(events[0].meta?.['Released status']).toBe('Still on cover');
  });

  it('counts days on cover in Singapore calendar days, to today while open', async () => {
    m.rows = multiHop();
    const events = await replacementChainSource.fetch(ref('SGA1111A'), RANGE);

    // 1 Jul → 11 Jul SGT is ten days; the open hop runs 11 Jul → 30 Jul.
    expect(events.find((e) => e.id === 'replacement:1:root-assigned')?.meta?.['Days on cover']).toBe('10');
    expect(events.find((e) => e.id === 'replacement:2:root-assigned')?.meta?.['Days on cover']).toBe('19');
  });
});

describe('replacementChainSource.fetch — as COVER', () => {
  it('reads the same rows from the covering vehicle’s side', async () => {
    m.rows = [hop({ next_cover: 'SGC3333C' })];

    const events = await replacementChainSource.fetch(ref('SGB2222B'), RANGE);

    expect(events.map((e) => [e.id, e.title])).toEqual([
      ['replacement:1:cover-assigned', 'Started covering SGA1111A'],
      ['replacement:1:cover-released', 'Stopped covering SGA1111A — replaced by SGC3333C'],
    ]);
  });

  it('drops the successor clause when nothing took the root over', async () => {
    m.rows = [hop()];
    const events = await replacementChainSource.fetch(ref('SGB2222B'), RANGE);
    expect(events[1].title).toBe('Stopped covering SGA1111A');
  });

  it('carries the hop reason and breakdown case into meta', async () => {
    m.rows = [hop()];
    const [assigned] = await replacementChainSource.fetch(ref('SGB2222B'), RANGE);
    expect(assigned.meta).toMatchObject({
      Root: 'SGA1111A',
      Cover: 'SGB2222B',
      Reason: 'Breakdown',
      'Breakdown case': 'BD-0007',
      Source: 'POOL',
    });
    expect(assigned.link).toBe('/replacements');
    expect(assigned.actor).toBe('CCE Lim');
  });
});

describe('replacementChainSource.fetch — sparse and absent data', () => {
  it('states an em dash for the columns old rows never filled in', async () => {
    m.rows = [hop({ reason: null, breakdown_case_id: null, replaced_vehicle: null, source: null, assigned_by: null })];

    const [assigned] = await replacementChainSource.fetch(ref('SGA1111A'), RANGE);

    expect(assigned.meta).toMatchObject({
      Reason: '—',
      'Breakdown case': '—',
      'Took over from': '—',
      Source: '—',
    });
    expect(assigned.actor).toBeUndefined();
    expect(assigned.detail).toBeUndefined();
  });

  it('drops a hop with no assigned_at rather than sorting it to the epoch', async () => {
    m.rows = [hop({ assigned_at: null, released_at: null })];
    expect(await replacementChainSource.fetch(ref('SGA1111A'), RANGE)).toEqual([]);
  });

  it('returns nothing when the chain table has not been migrated yet', async () => {
    m.rows = null;
    expect(await replacementChainSource.fetch(ref('SGA1111A'), RANGE)).toEqual([]);
    expect(await replacementChainSource.stats(ref('SGA1111A'))).toEqual({ count: 0, earliest: null });
  });
});

describe('replacementChainSource.stats', () => {
  it('reports the all-time hop count and the oldest assignment', async () => {
    m.rows = [{ total: 5, earliest: new Date('2025-03-04T00:30:00.000Z') }];
    expect(await replacementChainSource.stats(ref('SGA1111A'))).toEqual({
      count: 5,
      earliest: '2025-03-04T00:30:00.000Z',
    });
  });
});
