import { describe, expect, it } from 'vitest';
import {
  canClaimMobileRecovery,
  canViewMobileRecoveryPool,
  resolveMobileCallerWebUser,
} from './resolveCallerWebUser';

function mockPool(responses: unknown[][]) {
  let i = 0;
  return {
    request: () => {
      const inputs: Record<string, unknown> = {};
      return {
        input(name: string, _type: unknown, value: unknown) {
          inputs[name] = value;
          return this;
        },
        async query() {
          const rows = responses[i++] ?? [];
          return { recordset: rows };
        },
      };
    },
  };
}

describe('resolveMobileCallerWebUser', () => {
  it('returns exact email match', async () => {
    const pool = mockPool([
      [{ id: 24, full_name: 'Yong Chee Kong', email: 'ccr_1634@goldbell.com.sg' }],
    ]);
    const row = await resolveMobileCallerWebUser(pool as never, 'CCR_1634@goldbell.com.sg');
    expect(row?.id).toBe(24);
  });

  it('falls back to local-part when exact email is missing', async () => {
    const pool = mockPool([
      [],
      [{ id: 24, full_name: 'Yong Chee Kong', email: 'ccr_1634@goldbell.com.sg' }],
    ]);
    const row = await resolveMobileCallerWebUser(pool as never, 'ccr_1634@gbcr.com.sg');
    expect(row?.email).toBe('ccr_1634@goldbell.com.sg');
  });

  it('returns null when neither exact nor local-part match', async () => {
    const pool = mockPool([[], []]);
    await expect(resolveMobileCallerWebUser(pool as never, 'nobody@gbcr.com.sg')).resolves.toBeNull();
  });
});

describe('canClaimMobileRecovery', () => {
  it.each(['srt', 'recovery_team', 'super_admin', 'branch_manager'])(
    'allows the recovery-capable %s role',
    (role) => {
      expect(canClaimMobileRecovery({ role, roles: null })).toBe(true);
    },
  );

  it('recognizes an SRT secondary role', () => {
    expect(canClaimMobileRecovery({ role: 'cce', roles: 'cce,srt' })).toBe(true);
  });

  it.each(['cce', 'ccr', 'customer_service', 'FIELD_OFFICER'])(
    'rejects the non-recovery %s role',
    (role) => {
      expect(canClaimMobileRecovery({ role, roles: null })).toBe(false);
    },
  );
});

describe('canViewMobileRecoveryPool', () => {
  it.each(['ccr', 'srt', 'recovery_team', 'super_admin', 'branch_manager'])(
    'allows the recovery-pool %s role',
    (role) => {
      expect(canViewMobileRecoveryPool({ role, roles: null })).toBe(true);
    },
  );

  it.each(['cce', 'driver', 'inspector', 'FIELD_OFFICER'])(
    'rejects the unrelated %s role',
    (role) => {
      expect(canViewMobileRecoveryPool({ role, roles: null })).toBe(false);
    },
  );
});
