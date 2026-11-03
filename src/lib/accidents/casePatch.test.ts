import { describe, expect, it } from 'vitest';
import { casePatchSchema, datetimeValue, patchEntries } from './casePatch';

describe('casePatchSchema', () => {
  it('accepts enums, blanks (as null), text and dates', () => {
    const r = casePatchSchema.parse({
      severity: 'MAJOR', coverage: '', insurer: '  NTUC Income ', accidentAt: '2026-10-22T08:15', estReadyDate: '2026-11-01',
    });
    expect(r).toEqual({ severity: 'MAJOR', coverage: null, insurer: 'NTUC Income', accidentAt: '2026-10-22T08:15', estReadyDate: '2026-11-01' });
  });

  it('rejects unknown keys, bad enums, bad dates, long text and an empty patch', () => {
    expect(casePatchSchema.safeParse({ status: 'CLOSED' }).success).toBe(false);
    expect(casePatchSchema.safeParse({ claimStatus: 'MAYBE' }).success).toBe(false);
    expect(casePatchSchema.safeParse({ estReadyDate: '01/11/2026' }).success).toBe(false);
    expect(casePatchSchema.safeParse({ surveyorAt: 'tomorrow' }).success).toBe(false);
    expect(casePatchSchema.safeParse({ policyNo: 'x'.repeat(101) }).success).toBe(false);
    expect(casePatchSchema.safeParse({}).success).toBe(false);
  });
});

describe('datetimeValue', () => {
  it('reads a picker value as Singapore wall time; keeps an explicit offset', () => {
    expect(datetimeValue('2026-10-22T08:15').toISOString()).toBe('2026-10-22T00:15:00.000Z');
    expect(datetimeValue('2026-10-22T08:15:00Z').toISOString()).toBe('2026-10-22T08:15:00.000Z');
  });
});

describe('patchEntries', () => {
  it('lists changed fields in table order with their column', () => {
    const entries = patchEntries(casePatchSchema.parse({ workshop: 'Ah Seng', severity: 'MINOR' }));
    expect(entries.map((e) => [e.key, e.def.column, e.value])).toEqual([
      ['severity', 'severity', 'MINOR'],
      ['workshop', 'workshop', 'Ah Seng'],
    ]);
  });
});
