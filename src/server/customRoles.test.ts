import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(), getPool: vi.fn() }));

import { BUILT_IN_ROLES, isBuiltInRole } from './customRoles';

describe('built-in roles', () => {
  it('treats qc_lead as a built-in role', () => {
    expect(isBuiltInRole('qc_lead')).toBe(true);
    expect(BUILT_IN_ROLES).toContain('qc_lead');
  });

  it('does not treat an unknown key as built-in', () => {
    expect(isBuiltInRole('not_a_role')).toBe(false);
  });
});
