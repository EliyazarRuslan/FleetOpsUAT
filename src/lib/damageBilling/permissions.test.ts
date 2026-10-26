import { describe, expect, it } from 'vitest';
import { getAccessModule, isSensitiveAction } from '@/lib/accessCatalog';
import { DAMAGE_BILLING_ACTIONS, DAMAGE_BILLING_GRANTS } from './permissions';

const rolesFor = (action: string) =>
  DAMAGE_BILLING_GRANTS.filter((g) => g.action === action).map((g) => g.role).sort();

describe('damage billing catalog actions', () => {
  it('are all on the vehicle-checks module', () => {
    const keys = getAccessModule('vehicle-checks')?.actions.map((a) => a.key) ?? [];
    for (const key of DAMAGE_BILLING_ACTIONS) expect(keys).toContain(key);
    expect(DAMAGE_BILLING_ACTIONS).toEqual(['damage:assess', 'damage:approve-raise', 'damage:send', 'damage:outcome']);
  });

  it('only approve-raise is sensitive (deny unless granted)', () => {
    expect(isSensitiveAction('vehicle-checks', 'damage:approve-raise')).toBe(true);
    for (const a of ['damage:assess', 'damage:send', 'damage:outcome']) {
      expect(isSensitiveAction('vehicle-checks', a)).toBe(false);
    }
  });
});

describe('DAMAGE_BILLING_GRANTS', () => {
  it('assess and outcome: cce and admin_team', () => {
    expect(rolesFor('damage:assess')).toEqual(['admin_team', 'cce']);
    expect(rolesFor('damage:outcome')).toEqual(['admin_team', 'cce']);
  });

  it('send: cce only', () => {
    expect(rolesFor('damage:send')).toEqual(['cce']);
  });

  it('approve-raise: manager only', () => {
    expect(rolesFor('damage:approve-raise')).toEqual(['manager']);
  });

  it('never seeds super_admin rows and only seeds catalog actions', () => {
    expect(DAMAGE_BILLING_GRANTS.some((g) => g.role === 'super_admin')).toBe(false);
    for (const g of DAMAGE_BILLING_GRANTS) expect(DAMAGE_BILLING_ACTIONS).toContain(g.action);
  });
});
