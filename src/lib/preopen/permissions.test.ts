import { describe, expect, it } from 'vitest';
import { getAccessModule, isSensitiveAction } from '@/lib/accessCatalog';
import { legacyRolesFor, PREOPEN_ACTIONS, PREOPEN_GRANTS, PREOPEN_VIEW_ROLES } from './permissions';

const rolesFor = (action: string) =>
  PREOPEN_GRANTS.filter((g) => g.action === action).map((g) => g.role).sort();

describe('pre-open catalog module', () => {
  it('lists every PREOPEN_ACTIONS key', () => {
    const keys = getAccessModule('pre-open')?.actions.map((a) => a.key) ?? [];
    for (const key of PREOPEN_ACTIONS) expect(keys).toContain(key);
    expect(PREOPEN_ACTIONS).toEqual([
      'preopen:manage-actions',
      'preopen:waive-action',
      'preopen:workshop',
      'preopen:qc-sign',
      'preopen:override',
    ]);
  });

  it('only qc-sign and override are sensitive', () => {
    expect(isSensitiveAction('pre-open', 'preopen:qc-sign')).toBe(true);
    expect(isSensitiveAction('pre-open', 'preopen:override')).toBe(true);
    for (const a of ['preopen:manage-actions', 'preopen:waive-action', 'preopen:workshop']) {
      expect(isSensitiveAction('pre-open', a)).toBe(false);
    }
  });

  it('navigates to /pre-open', () => {
    expect(getAccessModule('pre-open')?.navHref).toBe('/pre-open');
  });
});

describe('PREOPEN_GRANTS', () => {
  it('grants exactly the spec roles per action', () => {
    expect(rolesFor('preopen:manage-actions')).toEqual(['admin_team', 'cce']);
    expect(rolesFor('preopen:waive-action')).toEqual(['cce', 'manager']);
    expect(rolesFor('preopen:workshop')).toEqual(['admin_team', 'cce']);
    expect(rolesFor('preopen:qc-sign')).toEqual(['qc_lead']);
    expect(rolesFor('preopen:override')).toEqual(['manager']);
  });

  it('never seeds super_admin rows and only seeds catalog actions', () => {
    expect(PREOPEN_GRANTS.some((g) => g.role === 'super_admin')).toBe(false);
    for (const g of PREOPEN_GRANTS) expect(PREOPEN_ACTIONS).toContain(g.action);
  });
});

describe('PREOPEN_VIEW_ROLES', () => {
  it('is the spec view-role list without super_admin', () => {
    expect(PREOPEN_VIEW_ROLES).toEqual(['cce', 'admin_team', 'traffic_controller', 'manager', 'qc_lead']);
  });
});

describe('legacyRolesFor', () => {
  it('prepends super_admin to the action grants', () => {
    expect(legacyRolesFor('preopen:qc-sign')).toEqual(['super_admin', 'qc_lead']);
    expect(legacyRolesFor('preopen:manage-actions')).toEqual(['super_admin', 'cce', 'admin_team']);
  });
});
