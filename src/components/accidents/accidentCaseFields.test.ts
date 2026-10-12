import { describe, expect, it } from 'vitest';
import { accidentEditValues, accidentSectionFields } from './accidentCaseFields';
import type { AccidentRow } from './types';

const row = {
  id: '1', vehicleNo: 'SBA1234A', section: 'Active Backlog', claimType: 'OD', cce: 'SHIRLEENCHIUXY',
  dateInWs: '2026-10-01T00:00:00.000Z', dateOfAccident: '13/07/2026 0930HRS', workshop: 'Ace',
} as unknown as AccidentRow;

const ctx = (editable: string[]) => ({ canEdit: (f: string) => editable.includes(f), personName: (v: string | null | undefined) => (v === 'SHIRLEENCHIUXY' ? 'Shirleen Chiu' : v ?? '') });

describe('accidentSectionFields', () => {
  it('shows the CCE name, not the code', () => {
    const cce = accidentSectionFields(row, 'case', ctx([])).find((f) => f.key === 'cce');
    expect(cce?.value).toBe('Shirleen Chiu');
  });
  it('only fields this role may edit carry an editor', () => {
    const fields = accidentSectionFields(row, 'case', ctx(['claimType']));
    expect(fields.filter((f) => f.edit).map((f) => f.key)).toEqual(['claimType']);
  });
  it('keeps the field order of the shared list (claim type before group)', () => {
    const keys = accidentSectionFields(row, 'case', ctx([])).map((f) => f.key);
    expect(keys.indexOf('claimType')).toBeLessThan(keys.indexOf('section'));
    expect(keys).not.toContain('vehicleNo');
  });
});

describe('accidentEditValues', () => {
  it('uses calendar dates for date fields and raw codes elsewhere', () => {
    expect(accidentEditValues(row, 'workshop').dateInWs).toBe('2026-10-01');
    expect(accidentEditValues(row, 'case').cce).toBe('SHIRLEENCHIUXY');
    expect(accidentEditValues(row, 'case').dateOfAccident).toBe('13/07/2026 0930HRS');
  });
});
