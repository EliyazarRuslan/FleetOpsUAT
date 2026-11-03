import { describe, expect, it } from 'vitest';
import { initialRoles, pickableRoles } from './roleDefaults';

const roles = [
  { key: 'customer_service', builtIn: true, hidden: true },
  { key: 'cce', builtIn: true },
  { key: 'super_admin', builtIn: true },
];

describe('initialRoles', () => {
  it('keeps the roles a user already holds, hidden or not', () => {
    expect(initialRoles(['customer_service'])).toEqual(['customer_service']);
  });
  it('starts a new user with no role so the admin picks one', () => {
    expect(initialRoles(undefined)).toEqual([]);
    expect(initialRoles([])).toEqual([]);
  });
});

describe('pickableRoles', () => {
  it('drops hidden roles nobody holds', () => {
    expect(pickableRoles(roles, []).map((r) => r.key)).toEqual(['cce', 'super_admin']);
  });
  it('keeps a hidden role that is already held, so the selection stays visible', () => {
    expect(pickableRoles(roles, ['customer_service']).map((r) => r.key)).toEqual(['customer_service', 'cce', 'super_admin']);
  });
});
