import { describe, expect, it } from 'vitest';
import { NO_SERVICING_STATUS, DUE_OR_OVERDUE, servicingLabel, servicingOptions } from './servicingStatus';

describe('servicingLabel', () => {
  it('names the sheet levels in sentence case', () => {
    expect(servicingLabel('4.Overdue')).toBe('Overdue');
    expect(servicingLabel('3.Servicing Due')).toBe('Servicing due');
    expect(servicingLabel('2.Due Soon')).toBe('Due soon');
    expect(servicingLabel('1.Not Due')).toBe('Not due');
  });
  it('keeps an unknown level readable', () => {
    expect(servicingLabel('5.Suspended')).toBe('Suspended');
    expect(servicingLabel(NO_SERVICING_STATUS)).toBe('No servicing status');
  });
});

describe('servicingOptions', () => {
  it('lists every status from the data, most urgent first, after the combined option', () => {
    const opts = servicingOptions([
      { value: '1.Not Due', count: 10 },
      { value: '4.Overdue', count: 2 },
      { value: NO_SERVICING_STATUS, count: 1 },
      { value: '3.Servicing Due', count: 3 },
    ]);
    expect(opts.map((o) => o.value)).toEqual(['', DUE_OR_OVERDUE, '4.Overdue', '3.Servicing Due', '1.Not Due', NO_SERVICING_STATUS]);
    expect(opts[1]).toMatchObject({ label: 'Overdue or due', count: 5 });
    expect(opts[2]).toMatchObject({ label: 'Overdue', count: 2 });
  });
});
