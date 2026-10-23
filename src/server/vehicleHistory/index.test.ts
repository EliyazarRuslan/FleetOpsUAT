import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { TimeRange, VehicleEventType, VehicleHistorySource, VehicleTimelineEvent } from './types';

/**
 * Orchestrator behaviour, with the sources and the plate lookup stubbed: the
 * real ones need a database, and what is worth pinning here is the merging,
 * the widening/cursor arithmetic and — above all — that ONE broken source
 * degrades to a partial timeline instead of a 500.
 */

const m = vi.hoisted(() => ({
  resolveVehicle: vi.fn(),
  suggestVehicles: vi.fn(),
  sourcesFor: vi.fn(),
  accidentSummary: vi.fn(async (): Promise<unknown> => null),
}));

vi.mock('./vehicle', () => ({
  resolveVehicle: m.resolveVehicle,
  suggestVehicles: m.suggestVehicles,
}));
vi.mock('./sources', () => ({ sourcesFor: m.sourcesFor }));
vi.mock('@/server/accidents/vehicleSummary', () => ({ vehicleAccidentSummary: m.accidentSummary }));

import {
  EXPORT_EVENT_CAP, getVehicleHistory, getVehicleHistoryExport, getVehicleHistorySummary,
} from './index';
import { MIN_PAGE_EVENTS } from './merge';

const NOW = new Date('2026-07-30T00:00:00.000Z');
const DAY_MS = 86_400_000;
const REF = { vehicleNumber: 'SGX1234A', vehicleId: 'veh_1' };

const SUMMARY = {
  vehicleNumber: 'SGX1234A', model: 'Hiace', company: 'ACME', cceOwner: 'Sam', status: 'AVAILABLE',
};

/** A source whose events are fixed; it returns whichever fall in the window. */
function stubSource(type: VehicleEventType, events: VehicleTimelineEvent[]): VehicleHistorySource {
  return {
    type,
    fetch: vi.fn(async (_ref, range: TimeRange) => events.filter((e) => {
      const at = Date.parse(e.at);
      return at >= range.from.getTime() && at < range.to.getTime();
    })),
    stats: vi.fn(async () => ({
      count: events.length,
      earliest: events.length > 0
        ? [...events].map((e) => e.at).sort()[0]
        : null,
    })),
  };
}

function brokenSource(type: VehicleEventType, message = 'table missing'): VehicleHistorySource {
  return {
    type,
    fetch: vi.fn(async () => { throw new Error(message); }),
    stats: vi.fn(async () => { throw new Error(message); }),
  };
}

function ev(id: string, daysAgo: number, type: VehicleEventType = 'job'): VehicleTimelineEvent {
  return {
    id, type, title: id,
    at: new Date(NOW.getTime() - daysAgo * DAY_MS).toISOString(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  m.resolveVehicle.mockResolvedValue({ ref: REF, summary: SUMMARY });
});

describe('getVehicleHistory', () => {
  it('merges every source into one newest-first timeline', async () => {
    m.sourcesFor.mockReturnValue([
      stubSource('job', [ev('job-old', 30), ev('job-new', 1)]),
      stubSource('accident', [ev('acc', 10, 'accident')]),
    ]);

    const page = await getVehicleHistory({ vehicle: 'SGX1234A', now: NOW });

    expect(page.events.map((e) => e.id)).toEqual(['job-new', 'acc', 'job-old']);
  });

  it('keeps the timeline up when one source throws', async () => {
    m.sourcesFor.mockReturnValue([
      stubSource('job', [ev('job-1', 5)]),
      brokenSource('wash'),
      stubSource('accident', [ev('acc-1', 6, 'accident')]),
    ]);

    const page = await getVehicleHistory({ vehicle: 'SGX1234A', now: NOW });

    expect(page.events.map((e) => e.id)).toEqual(['job-1', 'acc-1']);
    expect(page.failedSources).toEqual(['wash']);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("source 'wash' failed"),
      expect.any(Error),
    );
  });

  it('returns an empty page rather than throwing when every source fails', async () => {
    m.sourcesFor.mockReturnValue([brokenSource('job'), brokenSource('wash')]);

    await expect(getVehicleHistory({ vehicle: 'SGX1234A', now: NOW }))
      .resolves.toEqual({ events: [], nextBefore: null, failedSources: ['job', 'wash'] });
  });

  it('only queries the requested types', async () => {
    m.sourcesFor.mockReturnValue([stubSource('accident', [ev('acc', 2, 'accident')])]);

    const page = await getVehicleHistory({
      vehicle: 'SGX1234A', types: ['accident'], now: NOW,
    });

    expect(m.sourcesFor).toHaveBeenCalledWith(['accident']);
    expect(page.events.map((e) => e.type)).toEqual(['accident']);
  });

  it('drops an event a source returned from outside the window', async () => {
    // Sources are allowed to over-fetch at the edges, so the orchestrator
    // re-filters. `since` pins the schedule to a single slice, otherwise the
    // widening would legitimately reach the older event.
    const leaky: VehicleHistorySource = {
      type: 'job',
      fetch: vi.fn(async () => [ev('in-window', 5), ev('way-too-old', 5000)]),
      stats: vi.fn(async () => ({ count: 2, earliest: null })),
    };
    m.sourcesFor.mockReturnValue([leaky]);

    const page = await getVehicleHistory({
      vehicle: 'SGX1234A',
      since: new Date(NOW.getTime() - 30 * DAY_MS).toISOString(),
      now: NOW,
    });

    expect(page.events.map((e) => e.id)).toEqual(['in-window']);
    expect(page.nextBefore).toBeNull();
  });

  it('stops at the first chunk and hands back a cursor once the page is full', async () => {
    const many = Array.from({ length: MIN_PAGE_EVENTS + 5 }, (_, i) => ev(`e${i}`, i + 1));
    m.sourcesFor.mockReturnValue([stubSource('job', many)]);

    const page = await getVehicleHistory({ vehicle: 'SGX1234A', now: NOW });

    expect(page.events.length).toBeGreaterThanOrEqual(MIN_PAGE_EVENTS);
    // 90 days back from now — the first slice boundary, not the oldest event.
    expect(page.nextBefore).toBe(new Date(NOW.getTime() - 90 * DAY_MS).toISOString());
  });

  it('keeps widening past an empty chunk to reach older events', async () => {
    // Nothing in the last 90 days; the only event is ~200 days back, which
    // only the second (180-day) slice reaches.
    m.sourcesFor.mockReturnValue([stubSource('job', [ev('ancient', 200)])]);

    const page = await getVehicleHistory({ vehicle: 'SGX1234A', now: NOW });

    expect(page.events.map((e) => e.id)).toEqual(['ancient']);
  });

  it('reports exhaustion with a null cursor once the floor is reached', async () => {
    m.sourcesFor.mockReturnValue([stubSource('job', [ev('recent', 2)])]);

    const page = await getVehicleHistory({
      vehicle: 'SGX1234A',
      since: new Date(NOW.getTime() - 10 * DAY_MS).toISOString(),
      now: NOW,
    });

    expect(page.events.map((e) => e.id)).toEqual(['recent']);
    expect(page.nextBefore).toBeNull();
  });

  it('treats `before` as an exclusive cursor', async () => {
    const boundary = new Date(NOW.getTime() - 5 * DAY_MS);
    m.sourcesFor.mockReturnValue([stubSource('job', [ev('on-boundary', 5), ev('older', 6)])]);

    const page = await getVehicleHistory({
      vehicle: 'SGX1234A', before: boundary.toISOString(), now: NOW,
    });

    expect(page.events.map((e) => e.id)).toEqual(['older']);
  });

  it('pages without gaps or repeats across the cursor', async () => {
    // Enough events per chunk that each page fills and hands back a cursor —
    // with only a handful the first call would walk to the floor and the loop
    // below would never actually exercise the handoff.
    const all = Array.from({ length: 400 }, (_, i) => ev(`e${i}`, i + 1));
    m.sourcesFor.mockReturnValue([stubSource('job', all)]);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;

    do {
      const page: Awaited<ReturnType<typeof getVehicleHistory>> = await getVehicleHistory({
        vehicle: 'SGX1234A', before: cursor ?? undefined, now: NOW,
      });
      seen.push(...page.events.map((e) => e.id));
      cursor = page.nextBefore;
      pages += 1;
    } while (cursor && pages < 20);

    expect(pages).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual([...all.map((e) => e.id)].sort());
  });
});

describe('getVehicleHistoryExport', () => {
  it('uses the same exclusive upper date as the timeline', async () => {
    m.sourcesFor.mockReturnValue([stubSource('job', [ev('newer', 1), ev('boundary', 5), ev('older', 6)])]);
    const result = await getVehicleHistoryExport({ vehicle: 'SGX1234A', before: ev('boundary', 5).at, now: NOW });
    expect(result.events.map(e => e.id)).toEqual(['older']);
  });
  it('walks the whole schedule rather than stopping at a full page', async () => {
    m.sourcesFor.mockReturnValue([stubSource('job', [ev('recent', 1), ev('ancient', 3000)])]);

    const result = await getVehicleHistoryExport({ vehicle: 'SGX1234A', now: NOW });

    expect(result.events.map((e) => e.id)).toEqual(['recent', 'ancient']);
    expect(result.truncated).toBe(false);
  });

  it('honours the `since` floor', async () => {
    m.sourcesFor.mockReturnValue([stubSource('job', [ev('inside', 5), ev('outside', 500)])]);

    const result = await getVehicleHistoryExport({
      vehicle: 'SGX1234A',
      since: new Date(NOW.getTime() - 30 * DAY_MS).toISOString(),
      now: NOW,
    });

    expect(result.events.map((e) => e.id)).toEqual(['inside']);
  });

  it('flags truncation when the cap stops it with slices still unread', async () => {
    // More than the cap inside the first 90-day chunk, so the loop breaks with
    // the rest of the schedule unvisited.
    const many = Array.from({ length: EXPORT_EVENT_CAP + 10 }, (_, i) => ev(`e${i}`, 1 + (i % 80)));
    m.sourcesFor.mockReturnValue([stubSource('job', many)]);

    const result = await getVehicleHistoryExport({ vehicle: 'SGX1234A', now: NOW });

    expect(result.truncated).toBe(true);
    expect(result.events).toHaveLength(EXPORT_EVENT_CAP);
  });

  it('does not claim truncation when the last slice merely filled the cap', async () => {
    // Exactly the cap, all of it inside a `since` window that is a single
    // slice — nothing is left unread, so the workbook is complete.
    const exact = Array.from({ length: EXPORT_EVENT_CAP }, (_, i) => ev(`e${i}`, 1 + (i % 20)));
    m.sourcesFor.mockReturnValue([stubSource('job', exact)]);

    const result = await getVehicleHistoryExport({
      vehicle: 'SGX1234A',
      since: new Date(NOW.getTime() - 30 * DAY_MS).toISOString(),
      now: NOW,
    });

    expect(result.events).toHaveLength(EXPORT_EVENT_CAP);
    expect(result.truncated).toBe(false);
  });

  it('refuses to export a silently incomplete history', async () => {
    m.sourcesFor.mockReturnValue([stubSource('job', [ev('kept', 3)]), brokenSource('edit')]);

    await expect(getVehicleHistoryExport({ vehicle: 'SGX1234A', now: NOW })).rejects.toThrow('incomplete');
  });
});

describe('getVehicleHistorySummary', () => {
  it('totals the per-source counts and reports the earliest event', async () => {
    m.sourcesFor.mockReturnValue([
      stubSource('job', [ev('j1', 10), ev('j2', 400)]),
      stubSource('accident', [ev('a1', 900, 'accident')]),
    ]);

    const summary = await getVehicleHistorySummary('SGX1234A');

    expect(summary.vehicle).toEqual(SUMMARY);
    expect(summary.totalEvents).toBe(3);
    expect(summary.counts.job).toBe(2);
    expect(summary.counts.accident).toBe(1);
    expect(summary.counts.wash).toBe(0);
    expect(summary.firstEventAt).toBe(new Date(NOW.getTime() - 900 * DAY_MS).toISOString());
  });

  it('counts what it can when a source fails', async () => {
    m.sourcesFor.mockReturnValue([stubSource('job', [ev('j1', 1)]), brokenSource('lta')]);

    const summary = await getVehicleHistorySummary('SGX1234A');

    expect(summary.totalEvents).toBe(1);
    expect(summary.counts.lta).toBe(0);
    expect(summary.failedSources).toEqual(['lta']);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("stats for source 'lta' failed"),
      expect.any(Error),
    );
  });

  it('still reports counts for a plate neither vehicle master knows', async () => {
    m.resolveVehicle.mockResolvedValue({
      ref: { vehicleNumber: 'SGOLD9Z', vehicleId: null }, summary: null,
    });
    m.sourcesFor.mockReturnValue([stubSource('accident', [ev('a1', 2000, 'accident')])]);

    const summary = await getVehicleHistorySummary('SGOLD9Z');

    expect(summary.vehicle).toBeNull();
    expect(summary.totalEvents).toBe(1);
  });

  it('reports a null first-event date for a vehicle with no history', async () => {
    m.sourcesFor.mockReturnValue([stubSource('job', [])]);

    const summary = await getVehicleHistorySummary('SGX1234A');

    expect(summary.totalEvents).toBe(0);
    expect(summary.firstEventAt).toBeNull();
  });

  it('adds no accident block while accident management is off', async () => {
    m.sourcesFor.mockReturnValue([stubSource('job', [])]);
    const summary = await getVehicleHistorySummary('SGX1234A');
    expect(summary).not.toHaveProperty('accidents');
    expect(m.accidentSummary).toHaveBeenCalledWith('SGX1234A');
  });

  it('carries the accident block when there is one', async () => {
    const block = { incidents12m: 1, incidentsAll: 2, legacyCases: 0, downtimeDays: 9, repairCost: 800, worstSeverity: 'MAJOR' };
    m.accidentSummary.mockResolvedValueOnce(block);
    m.sourcesFor.mockReturnValue([stubSource('job', [])]);
    expect((await getVehicleHistorySummary('SGX1234A')).accidents).toEqual(block);
  });

  it('a failed accident block is logged and dropped, the summary still answers', async () => {
    m.accidentSummary.mockRejectedValueOnce(new Error('timeout'));
    m.sourcesFor.mockReturnValue([stubSource('job', [ev('j1', 1)])]);
    const summary = await getVehicleHistorySummary('SGX1234A');
    expect(summary.totalEvents).toBe(1);
    expect(summary).not.toHaveProperty('accidents');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('accident summary failed'), expect.any(Error));
  });
});
