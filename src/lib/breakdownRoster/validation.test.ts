import { describe, expect, it } from 'vitest';
import { doubleBookedIds, doubleBookings, doubleBookingMessage } from './validation';

const day = (date: string, main: string | null, standby2: string | null, standby3: string | null) => ({ date, main, standby2, standby3 });

describe('doubleBookedIds', () => {
  it('finds a person named in two slots on one day', () => {
    expect(doubleBookedIds(day('2026-10-01', 'yong', 'ken', 'yong'))).toEqual(['yong']);
  });
  it('ignores empty slots', () => {
    expect(doubleBookedIds(day('2026-10-01', 'yong', null, null))).toEqual([]);
    expect(doubleBookedIds(null)).toEqual([]);
  });
});

describe('doubleBookings', () => {
  it('lists every clash, by date', () => {
    expect(doubleBookings([day('2026-10-02', 'a', 'a', 'a'), day('2026-10-01', 'b', 'c', null), day('2026-10-03', 'x', 'y', 'y')]))
      .toEqual([{ date: '2026-10-02', userId: 'a' }, { date: '2026-10-03', userId: 'y' }]);
  });
});

describe('doubleBookingMessage', () => {
  it('names the person and the date', () => {
    const name = (id: string) => (id === 'y' ? 'Yong' : id);
    expect(doubleBookingMessage([{ date: '2026-10-03', userId: 'y' }], name)).toBe('Yong is in two slots on 2026-10-03. One person can hold only one slot a day.');
    expect(doubleBookingMessage([{ date: '2026-10-03', userId: 'y' }, { date: '2026-10-04', userId: 'k' }], name))
      .toBe('Yong is in two slots on 2026-10-03; k is in two slots on 2026-10-04. One person can hold only one slot a day.');
  });
});
