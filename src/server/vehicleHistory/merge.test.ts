import { describe, it, expect } from 'vitest';
import {
  CHUNK_DAYS, dedupeById, emptyCounts, parseTypes, sliceSchedule, sortAndDedupe,
  sortEvents, withinRange,
} from './merge';
import { VEHICLE_EVENT_TYPES, type VehicleTimelineEvent } from './types';

const DAY_MS = 86_400_000;
const END = new Date('2026-07-30T00:00:00.000Z');

function ev(id: string, at: string, type: VehicleTimelineEvent['type'] = 'job'): VehicleTimelineEvent {
  return { id, at, type, title: id };
}

describe('sliceSchedule', () => {
  it('starts with a 90-day chunk back from the cursor', () => {
    const [first] = sliceSchedule(END, new Date(0));
    expect(first.to).toEqual(END);
    expect(first.from).toEqual(new Date(END.getTime() - CHUNK_DAYS * DAY_MS));
  });

  it('widens each slice after the first so a quiet vehicle reaches history fast', () => {
    const spans = sliceSchedule(END, new Date(0))
      .slice(0, 4)
      .map((s) => Math.round((s.to.getTime() - s.from.getTime()) / DAY_MS));
    expect(spans).toEqual([90, 180, 360, 720]);
  });

  it('produces disjoint slices that share exact boundaries', () => {
    const slices = sliceSchedule(END, new Date(0));
    for (let i = 0; i < slices.length - 1; i += 1) {
      expect(slices[i].from).toEqual(slices[i + 1].to);
    }
  });

  it('always walks all the way down to the floor', () => {
    const slices = sliceSchedule(END, new Date(0));
    expect(slices[slices.length - 1].from).toEqual(new Date(0));
  });

  it('clamps the first slice when `since` is inside it', () => {
    const floor = new Date(END.getTime() - 10 * DAY_MS);
    const slices = sliceSchedule(END, floor);
    expect(slices).toHaveLength(1);
    expect(slices[0]).toEqual({ from: floor, to: END });
  });

  it('returns nothing when the floor is at or above the cursor', () => {
    expect(sliceSchedule(END, END)).toEqual([]);
    expect(sliceSchedule(END, new Date(END.getTime() + DAY_MS))).toEqual([]);
  });
});

describe('withinRange', () => {
  const range = { from: new Date('2026-01-01T00:00:00.000Z'), to: new Date('2026-02-01T00:00:00.000Z') };

  it('is inclusive of `from` and exclusive of `to`', () => {
    expect(withinRange(ev('a', '2026-01-01T00:00:00.000Z'), range)).toBe(true);
    expect(withinRange(ev('b', '2026-02-01T00:00:00.000Z'), range)).toBe(false);
  });

  it('rejects an unparseable timestamp rather than sorting it to the epoch', () => {
    expect(withinRange(ev('c', 'not-a-date'), range)).toBe(false);
  });
});

describe('sortEvents', () => {
  it('orders newest first', () => {
    const sorted = sortEvents([
      ev('old', '2025-01-01T00:00:00.000Z'),
      ev('new', '2026-01-01T00:00:00.000Z'),
    ]);
    expect(sorted.map((e) => e.id)).toEqual(['new', 'old']);
  });

  it('breaks ties by id so repeated calls return identical order', () => {
    const at = '2026-01-01T00:00:00.000Z';
    const input = [ev('c', at), ev('a', at), ev('b', at)];
    expect(sortEvents(input).map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(sortEvents([...input].reverse()).map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });

  it('does not mutate its input', () => {
    const input = [ev('old', '2025-01-01T00:00:00.000Z'), ev('new', '2026-01-01T00:00:00.000Z')];
    sortEvents(input);
    expect(input.map((e) => e.id)).toEqual(['old', 'new']);
  });
});

describe('dedupeById', () => {
  it('keeps the first occurrence of a repeated id', () => {
    const kept = dedupeById([ev('x', '2026-01-02T00:00:00.000Z'), ev('x', '2026-01-01T00:00:00.000Z')]);
    expect(kept).toHaveLength(1);
    expect(kept[0].at).toBe('2026-01-02T00:00:00.000Z');
  });

  it('leaves distinct ids alone', () => {
    expect(dedupeById([ev('a', '2026-01-01T00:00:00.000Z'), ev('b', '2026-01-01T00:00:00.000Z')]))
      .toHaveLength(2);
  });
});

describe('sortAndDedupe', () => {
  it('sorts before deduping, so the newest of a duplicated id survives', () => {
    const merged = sortAndDedupe([
      ev('dup', '2026-01-01T00:00:00.000Z'),
      ev('dup', '2026-06-01T00:00:00.000Z'),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0].at).toBe('2026-06-01T00:00:00.000Z');
  });
});

describe('parseTypes', () => {
  it('defaults to every type when absent or empty', () => {
    expect(parseTypes(undefined)).toEqual([...VEHICLE_EVENT_TYPES]);
    expect(parseTypes('')).toEqual([...VEHICLE_EVENT_TYPES]);
    expect(parseTypes('   ')).toEqual([...VEHICLE_EVENT_TYPES]);
  });

  it('keeps only the named types, in order, de-duplicated', () => {
    expect(parseTypes('accident, job ,accident')).toEqual(['accident', 'job']);
  });

  it('is case-insensitive', () => {
    expect(parseTypes('ACCIDENT')).toEqual(['accident']);
  });

  it('drops unknown names', () => {
    expect(parseTypes('job,nonsense')).toEqual(['job']);
  });

  it('falls back to every type when nothing survives, rather than showing none', () => {
    expect(parseTypes('nonsense,alsonothing')).toEqual([...VEHICLE_EVENT_TYPES]);
  });
});

describe('emptyCounts', () => {
  it('has a zero for every event type', () => {
    const counts = emptyCounts();
    expect(Object.keys(counts).sort()).toEqual([...VEHICLE_EVENT_TYPES].sort());
    expect(Object.values(counts).every((v) => v === 0)).toBe(true);
  });
});
