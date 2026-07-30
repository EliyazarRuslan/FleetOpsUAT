import { vi } from 'vitest';
import { runAuthContract, type RouteCase, type RouteHandler } from '@/test/authContract';

/**
 * Authorization contract for the Settings (People & Access) API surface.
 * Every write here is super_admin-gated; a couple of read endpoints are
 * authenticated-only (any signed-in user). Drives the shared matrix from
 * {@link runAuthContract}.
 */

const m = vi.hoisted(() => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  const makePool = () => ({
    request: vi.fn(() => {
      const c: { input: ReturnType<typeof vi.fn>; query: ReturnType<typeof vi.fn> } = {
        input: vi.fn(() => c),
        query: vi.fn(async () => ({ recordset: [], rowsAffected: [0] })),
      };
      return c;
    }),
  });
  return {
    AuthError,
    makePool,
    getUserFromRequest: vi.fn(),
    requireRole: vi.fn(),
  };
});

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.requireRole,
  AuthError: m.AuthError,
  hashPassword: vi.fn(async () => 'hashed'),
}));
vi.mock('@/lib/db', () => ({
  getReadPool: vi.fn(async () => m.makePool()),
  getPool: vi.fn(async () => m.makePool()),
  sql: {
    VarChar: Object.assign(() => 'VarChar', {}),
    NVarChar: Object.assign(() => 'NVarChar', {}),
    Int: 'Int',
    Bit: 'Bit',
    Date: 'Date',
    MAX: 'MAX',
  },
}));
vi.mock('@/server/fieldPermissions', () => ({
  clearFieldPermissionCache: vi.fn(),
  ensureFieldPermissionsTable: vi.fn(async () => {}),
}));
vi.mock('@/server/customRoles', () => ({
  BUILT_IN_ROLES: ['super_admin', 'branch_manager'],
  ensureCustomRolesTable: vi.fn(async () => {}),
  isBuiltInRole: vi.fn(() => false),
  getHiddenRoleKeys: vi.fn(async () => new Set<string>()),
  getValidRoleKeys: vi.fn(async () => new Set<string>(['super_admin', 'branch_manager'])),
}));
vi.mock('@/server/db', () => ({ db: {} }));
vi.mock('@/components/layout/nav-config', () => ({
  NAV_ITEMS: [{ href: '/dashboard', label: 'Dashboard' }],
}));

import { GET as fieldPermsGet, POST as fieldPermsPost } from '../settings/field-permissions/route';
import { GET as rolesGet, POST as rolesPost } from '../settings/roles/route';
import { PATCH as roleKeyPatch, DELETE as roleKeyDelete } from '../settings/roles/[key]/route';
import { GET as jobTypesGet, POST as jobTypesPost } from '../settings/job-types/route';
import { PATCH as jobTypePatch, DELETE as jobTypeDelete } from '../settings/job-types/[id]/route';
import { GET as usersGet, POST as usersPost } from '../settings/users/route';
import { GET as modulesGet, POST as modulesPost } from '../settings/modules/route';

const handles = {
  getUserFromRequest: m.getUserFromRequest,
  requireRole: m.requireRole,
  AuthError: m.AuthError,
};

const cases: RouteCase[] = [
  { method: 'GET', path: '/api/settings/field-permissions', handler: fieldPermsGet, gate: 'role' },
  { method: 'POST', path: '/api/settings/field-permissions', handler: fieldPermsPost, gate: 'role', body: {} },
  { method: 'GET', path: '/api/settings/roles', handler: rolesGet, gate: 'role' },
  { method: 'POST', path: '/api/settings/roles', handler: rolesPost, gate: 'role', body: {} },
  // Dynamic-route handlers type their ctx with route-specific param keys
  // ({ key } / { id }), which don't structurally unify with the harness's
  // generic Record<string,string> ctx — cast through unknown at the boundary.
  { method: 'PATCH', path: '/api/settings/roles/branch_manager', handler: roleKeyPatch as unknown as RouteHandler, gate: 'role', params: { key: 'branch_manager' }, body: { hidden: true } },
  { method: 'DELETE', path: '/api/settings/roles/custom_role', handler: roleKeyDelete as unknown as RouteHandler, gate: 'role', params: { key: 'custom_role' } },
  { method: 'GET', path: '/api/settings/job-types', handler: jobTypesGet, gate: 'auth' },
  { method: 'POST', path: '/api/settings/job-types', handler: jobTypesPost, gate: 'role', body: {} },
  { method: 'PATCH', path: '/api/settings/job-types/1', handler: jobTypePatch as unknown as RouteHandler, gate: 'role', params: { id: '1' }, body: {} },
  { method: 'DELETE', path: '/api/settings/job-types/1', handler: jobTypeDelete as unknown as RouteHandler, gate: 'role', params: { id: '1' } },
  { method: 'GET', path: '/api/settings/users', handler: usersGet, gate: 'role' },
  { method: 'POST', path: '/api/settings/users', handler: usersPost, gate: 'role', body: {} },
  { method: 'GET', path: '/api/settings/modules', handler: modulesGet, gate: 'role' },
  { method: 'POST', path: '/api/settings/modules', handler: modulesPost, gate: 'role', body: {} },
];

runAuthContract('authz contract — settings', handles, cases);
