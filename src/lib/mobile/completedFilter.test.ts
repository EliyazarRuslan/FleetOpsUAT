import { describe, expect, it } from 'vitest';
import {
  cardDaySg,
  dayLabel,
  EMPTY_COMPLETED_FILTER,
  filterCompleted,
  groupByDay,
  hasActiveFilter,
} from './completedFilter';
import type { AssignmentCard } from '@/lib/mobile/types';

function card(over: Record<string, unknown>): AssignmentCard {
  return {
    type: 'DETAILING',
    id: 'j1',
    vehicleNumber: 'SML4000G',
    dispatchedAt: '2026-08-03T02:00:00.000Z',
    completedAt: '2026-08-04T04:30:00.000Z',
    assignedDetailNo: 'CRSVC00182-01',
    detailNo: 'D-1',
    company: 'YASKAWA ASIA PACIFIC PTE. LTD.',
    assignedScope: 'Servicing',
    jobScope: 'Servicing · Aircond',
    ...over,
  } as unknown as AssignmentCard;
}

describe('cardDaySg', () => {
  it('uses the completion stamp converted to the SGT day', () => {
    // 2026-08-03 23:30 UTC = 2026-08-04 07:30 SGT — must bucket on the 4th.
    expect(cardDaySg(card({ completedAt: '2026-08-03T23:30:00.000Z' }))).toBe('2026-08-04');
  });

  it('falls back to dispatchedAt when completedAt is missing', () => {
    expect(cardDaySg(card({ completedAt: null }))).toBe('2026-08-03');
  });
});

describe('filterCompleted', () => {
  const cards = [
    card({ id: 'a', vehicleNumber: 'SML4000G', completedAt: '2026-08-04T04:00:00.000Z' }),
    card({ id: 'b', vehicleNumber: 'SNR1398K', assignedDetailNo: 'CRSVC00177-01', completedAt: '2026-07-28T04:00:00.000Z' }),
  ];

  it('passes everything through with the empty filter', () => {
    expect(filterCompleted(cards, EMPTY_COMPLETED_FILTER)).toHaveLength(2);
  });

  it('matches vehicle number case-insensitively', () => {
    const out = filterCompleted(cards, { q: 'sml4000', day: '', month: '' });
    expect(out.map((c) => c.id)).toEqual(['a']);
  });

  it('matches the per-visit detail number', () => {
    const out = filterCompleted(cards, { q: '00177-01', day: '', month: '' });
    expect(out.map((c) => c.id)).toEqual(['b']);
  });

  it('filters by exact SGT day', () => {
    const out = filterCompleted(cards, { q: '', day: '2026-08-04', month: '' });
    expect(out.map((c) => c.id)).toEqual(['a']);
  });

  it('filters by month, and day wins over month when both set', () => {
    expect(filterCompleted(cards, { q: '', day: '', month: '2026-07' }).map((c) => c.id)).toEqual(['b']);
    expect(filterCompleted(cards, { q: '', day: '2026-08-04', month: '2026-07' }).map((c) => c.id)).toEqual(['a']);
  });

  it('combines search with date filters', () => {
    expect(filterCompleted(cards, { q: 'SNR', day: '2026-08-04', month: '' })).toHaveLength(0);
  });
});

describe('groupByDay', () => {
  it('groups newest day first and keeps in-group order', () => {
    const groups = groupByDay([
      card({ id: 'a', completedAt: '2026-08-04T04:00:00.000Z' }),
      card({ id: 'b', completedAt: '2026-07-28T04:00:00.000Z' }),
      card({ id: 'c', completedAt: '2026-08-04T02:00:00.000Z' }),
    ]);
    expect(groups.map((g) => g.day)).toEqual(['2026-08-04', '2026-07-28']);
    expect(groups[0].cards.map((c) => c.id)).toEqual(['a', 'c']);
  });
});

describe('hasActiveFilter / dayLabel', () => {
  it('detects active filters', () => {
    expect(hasActiveFilter(EMPTY_COMPLETED_FILTER)).toBe(false);
    expect(hasActiveFilter({ q: ' ', day: '', month: '' })).toBe(false);
    expect(hasActiveFilter({ q: '', day: '2026-08-04', month: '' })).toBe(true);
  });

  it('formats the day header', () => {
    expect(dayLabel('2026-08-04')).toMatch(/Tue, 4 Aug 2026/);
    expect(dayLabel('')).toBe('Undated');
  });
});
