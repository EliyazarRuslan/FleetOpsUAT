import { describe, expect, it } from 'vitest';
import {
  BOOKED_STATUS_SQL,
  bookedBySlot,
  countsTowardBoard,
  laneOf,
  liveBreakdownCases,
  slotBooked,
  withCapacities,
} from './boardCounts';

describe('countsTowardBoard', () => {
  it('counts every status except CANCELLED (any case, padded)', () => {
    expect(countsTowardBoard('PENDING')).toBe(true);
    expect(countsTowardBoard('COMPLETED')).toBe(true);
    expect(countsTowardBoard('READY_RETURN')).toBe(true);
    expect(countsTowardBoard(null)).toBe(true);
    expect(countsTowardBoard('CANCELLED')).toBe(false);
    expect(countsTowardBoard(' cancelled ')).toBe(false);
  });
  it('mirrors the SQL predicate the server counts with', () => {
    expect(BOOKED_STATUS_SQL).toContain("<> 'CANCELLED'");
    expect(BOOKED_STATUS_SQL).toContain('IS NULL');
  });
});

describe('laneOf', () => {
  it('puts a blank lane in 0930, like the board does', () => {
    expect(laneOf(null)).toBe('0930');
    expect(laneOf('  ')).toBe('0930');
    expect(laneOf(' 1130 ')).toBe('1130');
  });
});

describe('bookedBySlot', () => {
  it('sums grouped rows per lane and skips cancelled rows', () => {
    const rows = [
      { timeSlot: '0930', status: 'PENDING', count: 2 },
      { timeSlot: '0930', status: 'COMPLETED', count: 1 },
      { timeSlot: '0930', status: 'CANCELLED', count: 4 },
      { timeSlot: '1330', status: 'READY_RETURN', count: 1 },
      { timeSlot: null, status: null, count: 1 },
    ];
    expect(bookedBySlot(rows)).toEqual({ '0930': 4, '1330': 1 });
  });
  it('ignores junk counts', () => {
    expect(bookedBySlot([{ timeSlot: '1130', status: 'PENDING', count: Number.NaN }])).toEqual({});
  });
});

describe('slotBooked', () => {
  it('prefers the server booked count over the visible rows', () => {
    expect(slotBooked({ '0930': 5 }, '0930', 3)).toBe(5);
  });
  it('falls back to the visible rows when the server count is missing', () => {
    expect(slotBooked(undefined, '0930', 3)).toBe(3);
    expect(slotBooked({}, '1130', 2)).toBe(2);
  });
});

describe('withCapacities', () => {
  const meta = [
    { key: '0930', label: '0930 - 1000', maxSlots: 9 },
    { key: '1330', label: '1330 - 1400', maxSlots: 7 },
  ];
  it('overrides the seed capacity with the live one', () => {
    expect(withCapacities(meta, { '0930': 15, '1330': 15 })).toEqual([
      { key: '0930', label: '0930 - 1000', maxSlots: 15 },
      { key: '1330', label: '1330 - 1400', maxSlots: 15 },
    ]);
  });
  it('keeps the seed while capacities are still loading', () => {
    expect(withCapacities(meta, undefined)).toEqual(meta);
  });
  it('does not mutate the input', () => {
    withCapacities(meta, { '0930': 1 });
    expect(meta[0].maxSlots).toBe(9);
  });
});

describe('liveBreakdownCases', () => {
  it('keeps every case that is not cancelled itself, whatever its planner job status', () => {
    // A case and its planner job are independent: cancelling or completing
    // the job leaves the case open work until the case itself closes.
    const cases = [
      { id: 'a', status: 'OPEN', sourceJob: { status: 'IN_PROGRESS' } },
      { id: 'b', status: 'OPEN', sourceJob: { status: 'CANCELLED' } },
      { id: 'c', status: 'CANCELLED', sourceJob: null },
      { id: 'd', status: 'OPEN' },
      { id: 'e', status: 'OPEN', sourceJob: { status: 'COMPLETED' } },
    ];
    expect(liveBreakdownCases(cases).map((c) => c.id)).toEqual(['a', 'b', 'd', 'e']);
  });
});
