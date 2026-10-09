import { describe, expect, it } from 'vitest';
import { canAccessMobileApp, type SessionAccount } from './sessionAccount';

function account(role: string, roles: string | null = null, status = 'active'): SessionAccount {
  return {
    id: 1,
    email: 'user@example.com',
    role: role as SessionAccount['role'],
    roles,
    branch_id: null,
    status,
    password_hash: 'hash',
    must_change_password: false,
    locked_until: null,
  };
}

describe('canAccessMobileApp', () => {
  it.each(['ccr', 'srt', 'driver', 'recovery_team', 'inspector', 'super_admin', 'branch_manager'])(
    'allows the mobile-capable %s role',
    (role) => expect(canAccessMobileApp(account(role))).toBe(true),
  );

  it('allows a mobile-capable secondary role', () => {
    expect(canAccessMobileApp(account('cce', 'cce,srt'))).toBe(true);
  });

  it.each(['cce', 'customer_service', 'finance'])(
    'rejects the non-mobile %s role',
    (role) => expect(canAccessMobileApp(account(role))).toBe(false),
  );

  it('rejects inactive accounts even when their role is mobile-capable', () => {
    expect(canAccessMobileApp(account('srt', null, 'inactive'))).toBe(false);
  });
});
