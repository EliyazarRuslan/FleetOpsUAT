import { describe, expect, it } from 'vitest';
import type { RosterRate } from '@/lib/breakdownRoster/types';
import { draftsToInputs, groupBySlot, newDraft, removeDraft, sortRates, toDrafts, updateDraft } from './rates.helpers';

const rate: RosterRate = { id: 7, slot: 1, dayType: 'SAT', amount: 40, effectiveFrom: '2026-01-01', effectiveTo: null, userId: null, note: null };

describe('rate drafts', () => {
  it('round-trips a rate through a draft', () => {
    const [draft] = toDrafts([rate]);
    expect(draft).toMatchObject({ key: 'rate-7', id: 7, amount: '40.00', effectiveTo: '', userId: '', note: '' });
    const conv = draftsToInputs([draft]);
    expect(conv.ok).toBe(true);
    if (conv.ok) expect(conv.inputs[0]).toEqual({ id: 7, slot: 1, dayType: 'SAT', amount: 40, effectiveFrom: '2026-01-01', effectiveTo: null, userId: null, note: null });
  });

  it('updates and removes immutably by key', () => {
    const drafts = toDrafts([rate]);
    const updated = updateDraft(drafts, 'rate-7', { amount: '45' });
    expect(updated[0].amount).toBe('45');
    expect(drafts[0].amount).toBe('40.00');
    expect(removeDraft(updated, 'rate-7')).toEqual([]);
    expect(newDraft(3, 2, '2026-09-01')).toMatchObject({ key: 'new-2', slot: 3, dayType: 'WEEKDAY', amount: '0.00' });
  });

  it('reports the first invalid row', () => {
    const base = newDraft(2, 1, '2026-09-01');
    expect(draftsToInputs([{ ...base, amount: '-1' }])).toEqual({ ok: false, error: 'Row 1: amount must be a number ≥ 0.' });
    expect(draftsToInputs([{ ...base, amount: 'abc' }]).ok).toBe(false);
    expect(draftsToInputs([{ ...base, effectiveFrom: '' }])).toEqual({ ok: false, error: 'Row 1: effective-from date is required.' });
    expect(draftsToInputs([base, { ...base, key: 'x', effectiveTo: '2026-08-01' }])).toEqual({ ok: false, error: 'Row 2: effective-to is before effective-from.' });
    const ok = draftsToInputs([{ ...base, amount: '12.345', userId: ' u1 ', note: ' n ' }]);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.inputs[0]).toMatchObject({ amount: 12.35, userId: 'u1', note: 'n', id: undefined });
  });

  it('groups by slot with every slot present', () => {
    const g = groupBySlot([rate, { ...rate, id: 8, slot: 3 }]);
    expect(g[1]).toHaveLength(1);
    expect(g[2]).toEqual([]);
    expect(g[3]).toHaveLength(1);
  });

  it('sorts by day type, general before per-person, newest first', () => {
    const sorted = sortRates([
      { dayType: 'SUNPH', effectiveFrom: '2026-01-01', userId: null },
      { dayType: 'WEEKDAY', effectiveFrom: '2026-01-01', userId: 'ken' },
      { dayType: 'WEEKDAY', effectiveFrom: '2025-03-01', userId: null },
      { dayType: 'WEEKDAY', effectiveFrom: '2026-01-01', userId: null },
    ]);
    expect(sorted.map((r) => `${r.dayType}:${r.effectiveFrom}:${r.userId ?? '*'}`)).toEqual([
      'WEEKDAY:2026-01-01:*',
      'WEEKDAY:2025-03-01:*',
      'WEEKDAY:2026-01-01:ken',
      'SUNPH:2026-01-01:*',
    ]);
  });
});
