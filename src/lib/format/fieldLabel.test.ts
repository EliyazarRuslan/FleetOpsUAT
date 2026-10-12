import { describe, expect, it } from 'vitest';
import { editFieldLabel, fieldLabel, readOnlyFieldLabel } from './fieldLabel';

describe('fieldLabel', () => {
  it('keeps acronyms from the access catalog', () => {
    expect(fieldLabel('jobPic')).toBe('Job PIC');
    expect(fieldLabel('detailId')).toBe('Detail ID');
  });

  it('sentence-cases catalog title-case labels', () => {
    expect(fieldLabel('jobScope')).toBe('Job scope');
    expect(fieldLabel('vehReplRemarks')).toBe('Veh repl remarks');
  });

  it('humanizes unknown camelCase and snake_case keys', () => {
    expect(fieldLabel('nextServiceMileage')).toBe('Next service mileage');
    expect(fieldLabel('last_servicing_date')).toBe('Last servicing date');
  });

  it('spells out known acronyms in unknown keys', () => {
    expect(fieldLabel('cceHandoverNote')).toBe('CCE handover note');
    expect(fieldLabel('srtName')).toBe('SRT name');
    expect(fieldLabel('vepNumber')).toBe('VEP number');
  });

  it('leaves an already human label alone', () => {
    expect(fieldLabel('Job PIC')).toBe('Job PIC');
    expect(fieldLabel('Remarks')).toBe('Remarks');
  });

  it('returns an empty string for a blank key', () => {
    expect(fieldLabel('')).toBe('');
    expect(fieldLabel('  ')).toBe('');
  });

  it('builds edit and read-only aria labels', () => {
    expect(editFieldLabel('jobPic')).toBe('Edit Job PIC');
    expect(readOnlyFieldLabel('jobScope')).toBe('Job scope (read-only)');
  });
});
