import { describe, expect, it } from 'vitest';
import { MAX_CHILD_SEATS } from '@/lib/limousineTrip';
import { creditNoteOf, discountPercentOf, seatCountOf } from './preJobCharges';

describe('seatCountOf', () => {
  it('clamps to whole seats within the limit', () => {
    expect(seatCountOf('2.7')).toBe(2);
    expect(seatCountOf('-3')).toBe(0);
    expect(seatCountOf('')).toBe(0);
    expect(seatCountOf('abc')).toBe(0);
    expect(seatCountOf(String(MAX_CHILD_SEATS + 5))).toBe(MAX_CHILD_SEATS);
  });
});

describe('discountPercentOf', () => {
  it('clamps to 0–100 with two decimals', () => {
    expect(discountPercentOf('12.345')).toBe(12.35);
    expect(discountPercentOf('150')).toBe(100);
    expect(discountPercentOf('-1')).toBe(0);
    expect(discountPercentOf('')).toBe(0);
  });
});

describe('creditNoteOf', () => {
  it('describes each credit state', () => {
    expect(creditNoteOf({ state: 'no-date' }, '')).toMatch(/Set the PU Date/);
    expect(creditNoteOf({ state: 'loading' }, '2026-01-02')).toBe('Checking the Master contract…');
    expect(creditNoteOf({ state: 'error', message: 'boom' }, '2026-01-02')).toBe('boom');
    expect(creditNoteOf({ state: 'no-contract' }, '2026-01-02')).toMatch(/^No Master contract for this account on /);
    expect(creditNoteOf({ state: 'ready', creditsLeft: 0 }, '2026-01-02')).toBe('No Limousine credits left on the Master contract.');
    expect(creditNoteOf({ state: 'ready', creditsLeft: 1 }, '2026-01-02')).toBe('1 Credit left');
    expect(creditNoteOf({ state: 'ready', creditsLeft: 3 }, '2026-01-02')).toBe('3 Credits left');
  });
});
