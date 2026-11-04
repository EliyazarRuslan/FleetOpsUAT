import { describe, expect, it } from 'vitest';
import { ROLES, humanizeRole, roleTone } from './types';

describe('qc_lead role labels', () => {
  it('labels qc_lead as "QC Lead"', () => {
    expect(humanizeRole('qc_lead')).toBe('QC Lead');
  });

  it('draws qc_lead badges from the success tone', () => {
    expect(roleTone('qc_lead')).toBe('success');
  });

  it('offers qc_lead in the role list', () => {
    expect(ROLES).toContain('qc_lead');
  });
});
