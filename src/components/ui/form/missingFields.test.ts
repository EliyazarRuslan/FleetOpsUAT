import { describe, expect, it } from 'vitest';
import { missingFields, missingSummary, submitHintText } from './missingFields';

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

describe('submitHintText', () => {
  it('is the plain missing summary when no lookup holds unmatched text', () => {
    expect(submitHintText(['Vehicle plate', 'Driver'], [])).toBe('Missing: Vehicle plate, Driver');
  });
  it('says "Pick a plate from the list" instead of listing that field as missing', () => {
    expect(
      submitHintText(['Vehicle plate', 'Driver'], [{ label: 'Vehicle plate', message: 'Pick a plate from the list' }]),
    ).toBe('Pick a plate from the list · Missing: Driver');
  });
  it('still flags unmatched text on a field that already has a stored value', () => {
    expect(submitHintText([], [{ label: 'Company', message: 'Pick a company from the list' }])).toBe(
      'Pick a company from the list',
    );
  });
  it('lists each pick message once', () => {
    const drafts = [
      { label: 'Outgoing', message: 'Pick a plate from the list' },
      { label: 'Incoming', message: 'Pick a plate from the list' },
    ];
    expect(submitHintText([], drafts)).toBe('Pick a plate from the list');
  });
});
