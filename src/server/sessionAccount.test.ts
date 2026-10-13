import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ getReadPool: vi.fn(), sql: {} }));
vi.mock('@/lib/jwt-secrets', () => ({ getWebJwtSecret: () => new Uint8Array([1, 2, 3]) }));

import { accountPrincipal, canAccessMobileApp, type SessionAccount } from './sessionAccount';

const base: SessionAccount = {
  id: 7, email: 'ana@example.com', role: 'super_admin', roles: 'super_admin', branch_id: null,
  status: 'active', password_hash: 'x', must_change_password: false, locked_until: null,
};

describe('accountPrincipal', () => {
  it('carries the curated display name so audit rows store a name, not an email', () => {
    expect(accountPrincipal({ ...base, full_name: '  Ana Tan ' }).fullName).toBe('Ana Tan');
  });

  it('leaves fullName unset when the account has no name, so callers fall back to email', () => {
    expect(accountPrincipal({ ...base, full_name: null }).fullName).toBeUndefined();
    expect(accountPrincipal({ ...base, full_name: '   ' }).fullName).toBeUndefined();
    expect(accountPrincipal(base).fullName).toBeUndefined();
  });

  it('keeps the email as the identity column value', () => {
    expect(accountPrincipal({ ...base, full_name: 'Ana Tan' }).email).toBe('ana@example.com');
  });
});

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
