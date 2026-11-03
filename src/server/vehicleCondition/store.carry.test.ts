import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { carriedMarkId, missingBaselineMarks } from './store.carry';
import type { ConditionMarkDto } from './rows';

const C = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const base = (id: string, over: Partial<ConditionMarkDto> = {}): ConditionMarkDto => ({
  id, view: 'LEFT', x: 0.4, y: 0.5, zone: 'Left door', damageType: 'DENT', severity: 'MAJOR', note: 'n',
  status: 'NEW', baselineMarkId: null, createdAt: null, ...over,
});

describe('carriedMarkId', () => {
  it('is a stable uuid v4 per (condition, baseline mark)', () => {
    const id = carriedMarkId(C, 'b1');
    expect(z.uuid({ version: 'v4' }).safeParse(id).success).toBe(true);
    expect(carriedMarkId(C, 'b1')).toBe(id);
    expect(carriedMarkId(C, 'b2')).not.toBe(id);
    expect(carriedMarkId('other', 'b1')).not.toBe(id);
  });
});

describe('missingBaselineMarks', () => {
  it('adds every uncited, non-resolved baseline mark as PRE_EXISTING with a stable id', () => {
    const out = missingBaselineMarks(C, [{ baselineMarkId: 'b1' }, { baselineMarkId: null }], [
      base('b1'), base('b2', { view: 'FRONT', x: 0.1 }), base('b3', { status: 'RESOLVED' }),
    ]);
    expect(out).toEqual([{
      id: carriedMarkId(C, 'b2'), view: 'FRONT', x: 0.1, y: 0.5, damageType: 'DENT', severity: 'MAJOR', note: 'n',
      status: 'PRE_EXISTING', baselineMarkId: 'b2',
    }]);
  });

  it('nothing to add when every baseline mark is cited (as still there or repaired)', () => {
    expect(missingBaselineMarks(C, [{ baselineMarkId: 'b1' }], [base('b1')])).toEqual([]);
    expect(missingBaselineMarks(C, [], [])).toEqual([]);
  });
});
