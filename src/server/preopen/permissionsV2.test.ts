/**
 * Access Control v2 with exactly the rows the pre-open seed writes
 * (PREOPEN_SEED_ROWS): each action resolves to its spec §9 grant list, and a
 * view-only role never inherits a non-sensitive action through module view.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthUser, Role } from '@/types/auth';

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));

vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => ({ request: () => ({ query: queryMock }) })),
  getPool: vi.fn(async () => ({ request: () => ({ query: vi.fn(async () => ({})) }) })),
}));

import { AuthError } from '@/lib/auth';
import { POLICY_ROLE, POLICY_MODULE, POLICY_V2_FIELD } from '@/lib/accessCatalog';
import { clearFieldPermissionCache } from '@/server/fieldPermissions';
import { canPerformAction, requirePrincipalAction } from '@/server/accessControl';
import {
  PREOPEN_ACTIONS, PREOPEN_GRANTS, PREOPEN_SEED_ROWS, PREOPEN_VIEW_ROLES, legacyRolesFor,
  type PreopenAction,
} from '@/lib/preopen/permissions';

const MODULE = 'pre-open';

function seededRows() {
  return [
    { role: POLICY_ROLE, module: POLICY_MODULE, field_name: POLICY_V2_FIELD, can_edit: true },
    ...PREOPEN_SEED_ROWS.map((r) => ({ role: r.role, module: MODULE, field_name: r.field, can_edit: r.canEdit })),
  ];
}

const granted = (role: Role, action: PreopenAction) =>
  PREOPEN_GRANTS.some((g) => g.role === role && g.action === action);

const userWith = (...roles: Role[]): AuthUser =>
  ({ userId: 7, email: 'u@gbcr.test', role: roles[0], roles, branchId: null });

beforeEach(() => {
  clearFieldPermissionCache();
  queryMock.mockReset();
  queryMock.mockResolvedValue({ recordset: seededRows() });
});

describe('pre-open actions under v2 with the seeded rows', () => {
  it.each(PREOPEN_VIEW_ROLES.flatMap((role) => PREOPEN_ACTIONS.map((action) => [role, action] as const)))(
    '%s / %s resolves to the spec grant',
    async (role, action) => {
      expect(await canPerformAction([role], MODULE, action)).toBe(granted(role, action));
    },
  );

  it('denies traffic_controller and qc_lead waive-action and manage-actions', async () => {
    for (const role of ['traffic_controller', 'qc_lead'] as Role[]) {
      for (const action of ['preopen:waive-action', 'preopen:manage-actions'] as PreopenAction[]) {
        const call = requirePrincipalAction(userWith(role), MODULE, action, { legacyRoles: legacyRolesFor(action) });
        await expect(call).rejects.toBeInstanceOf(AuthError);
      }
    }
  });

  it('denies manager manage-actions and workshop but allows waive-action', async () => {
    const manager = userWith('manager');
    await expect(requirePrincipalAction(manager, MODULE, 'preopen:manage-actions')).rejects.toBeInstanceOf(AuthError);
    await expect(requirePrincipalAction(manager, MODULE, 'preopen:workshop')).rejects.toBeInstanceOf(AuthError);
    await expect(requirePrincipalAction(manager, MODULE, 'preopen:waive-action')).resolves.toBe(manager);
  });

  it('a held granting role still wins over a held denied role (union)', async () => {
    expect(await canPerformAction(['qc_lead', 'cce'], MODULE, 'preopen:waive-action')).toBe(true);
  });
});

describe('PREOPEN_SEED_ROWS', () => {
  it('has one row per (role, field) and no super_admin row', () => {
    const keys = PREOPEN_SEED_ROWS.map((r) => `${r.role}::${r.field}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(PREOPEN_SEED_ROWS.some((r) => r.role === 'super_admin')).toBe(false);
  });
});
