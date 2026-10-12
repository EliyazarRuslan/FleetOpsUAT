import { describe, expect, it } from 'vitest';
import { missingFields, missingSummary } from './missingFields';

describe('missingFields', () => {
  it('lists labels of required checks that are not satisfied, in order', () => {
    expect(
      missingFields([
        { label: 'Plate', value: '' },
        { label: 'Workshop', value: '  ' },
        { label: 'Repair type', value: 'SERVICING' },
        { label: 'Replacement decision', ok: false },
      ]),
    ).toEqual(['Plate', 'Workshop', 'Replacement decision']);
  });
  it('skips checks that are switched off', () => {
    expect(missingFields([{ label: 'Job PIC', value: '', when: false }])).toEqual([]);
  });
});

describe('missingSummary', () => {
  it('reads "Missing: A, B"', () => {
    expect(missingSummary(['Plate', 'Workshop'])).toBe('Missing: Plate, Workshop');
  });
  it('is empty when nothing is missing', () => {
    expect(missingSummary([])).toBe('');
  });
});
