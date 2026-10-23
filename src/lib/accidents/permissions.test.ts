import { describe, expect, it } from 'vitest';
import { getAccessModule, isSensitiveAction } from '@/lib/accessCatalog';
import { ACCIDENT_MANAGEMENT_ACTIONS, ACCIDENT_MANAGEMENT_GRANTS } from './permissions';

const rolesFor = (action: string) =>
  ACCIDENT_MANAGEMENT_GRANTS.filter((g) => g.action === action).map((g) => g.role).sort();

describe('accident management catalog actions', () => {
  it('are all on the accidents module', () => {
    const keys = getAccessModule('accidents')?.actions.map((a) => a.key) ?? [];
    for (const key of ACCIDENT_MANAGEMENT_ACTIONS) expect(keys).toContain(key);
    expect(ACCIDENT_MANAGEMENT_ACTIONS).toEqual([
      'report-create', 'report-void', 'set-status', 'edit-costs', 'reveal-nric', 'override-hold', 'email-report',
    ]);
  });

  it('NRIC reveal and hold override are sensitive (deny unless granted)', () => {
    expect(isSensitiveAction('accidents', 'reveal-nric')).toBe(true);
    expect(isSensitiveAction('accidents', 'override-hold')).toBe(true);
  });
});

describe('ACCIDENT_MANAGEMENT_GRANTS', () => {
  it('reveal-nric: cce and manager (super_admin bypasses)', () => {
    expect(rolesFor('reveal-nric')).toEqual(['cce', 'manager']);
  });

  it('override-hold: manager only', () => {
    expect(rolesFor('override-hold')).toEqual(['manager']);
  });

  it('office actions: cce and admin_team', () => {
    for (const a of ['report-void', 'set-status', 'edit-costs', 'email-report']) {
      expect(rolesFor(a)).toEqual(['admin_team', 'cce']);
    }
  });

  it('report-create also reaches the mobile CCR / SRT', () => {
    expect(rolesFor('report-create')).toEqual(['admin_team', 'cce', 'ccr', 'srt']);
  });

  it('never seeds super_admin rows and only seeds catalog actions', () => {
    expect(ACCIDENT_MANAGEMENT_GRANTS.some((g) => g.role === 'super_admin')).toBe(false);
    for (const g of ACCIDENT_MANAGEMENT_GRANTS) expect(ACCIDENT_MANAGEMENT_ACTIONS).toContain(g.action);
  });
});
