import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { NextRequest } from 'next/server';
import type { AuthUser, Role } from '@/types/auth';

const { queryMock, getReadPoolMock, getPoolMock, getUserMock } = vi.hoisted(() => {
  const queryMock = vi.fn();
  const requestMock = vi.fn(() => ({ query: queryMock }));
  const getReadPoolMock = vi.fn(async () => ({ request: requestMock }));
  // Write pool only used by ensureFieldPermissionsTable's DDL — always succeeds.
  const ddlRequestMock = vi.fn(() => ({ query: vi.fn(async () => ({})) }));
  const getPoolMock = vi.fn(async () => ({ request: ddlRequestMock }));
  const getUserMock = vi.fn();
  return { queryMock, getReadPoolMock, getPoolMock, getUserMock };
});

vi.mock('@/lib/db', () => ({
  getReadPool: getReadPoolMock,
  getPool: getPoolMock,
}));

vi.mock('@/lib/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth')>('@/lib/auth');
  return { ...actual, getUserFromRequest: getUserMock };
});

import { AuthError } from '@/lib/auth';
import { POLICY_ROLE, POLICY_MODULE, POLICY_V2_FIELD } from '@/lib/accessCatalog';
import { clearFieldPermissionCache } from './fieldPermissions';
import {
  canPerformAction, canViewModuleFor, requireModuleView, requireModuleCreate, requireModuleAction,
} from './accessControl';

type PermRow = { role: string; module: string; field_name: string; can_edit: boolean };

const request = {} as NextRequest;

/** Marker row that switches the engine to v2 deny-by-default. */
const V2_MARKER: PermRow = {
  role: POLICY_ROLE, module: POLICY_MODULE, field_name: POLICY_V2_FIELD, can_edit: true,
};

function setRows(rows: PermRow[]) {
  queryMock.mockResolvedValueOnce({ recordset: rows });
}

function asUser(...roles: Role[]) {
  getUserMock.mockResolvedValue({
    userId: 1, email: 'u@gbcr.test', role: roles[0], roles, branchId: null,
  } satisfies AuthUser);
}

/** Assert the helper rejects with a 403 AuthError. */
async function expect403(promise: Promise<unknown>) {
  await expect(promise).rejects.toBeInstanceOf(AuthError);
  await promise.catch((e: AuthError) => expect(e.status).toBe(403));
}

beforeEach(() => {
  vi.clearAllMocks();
  // mockReset (not clear) — super_admin tests short-circuit before querying,
  // so an unconsumed mockResolvedValueOnce would leak into the next test.
  queryMock.mockReset();
  queryMock.mockResolvedValue({ recordset: [] });
  clearFieldPermissionCache();
});

describe('legacy mode (no policy marker)', () => {
  it('legacyRoles gates the module when no rows exist', async () => {
    setRows([]);
    asUser('finance');
    await expect403(requireModuleView(request, 'detailing', { legacyRoles: ['cce'] }));
  });

  it('legacyRoles allows a held role', async () => {
    setRows([]);
    asUser('cce');
    const user = await requireModuleView(request, 'detailing', { legacyRoles: ['cce', 'finance'] });
    expect(user.email).toBe('u@gbcr.test');
  });

  it('omitting legacyRoles keeps the endpoint login-only', async () => {
    setRows([]);
    asUser('driver');
    await expect(requireModuleView(request, 'detailing')).resolves.toBeTruthy();
    await expect(requireModuleCreate(request, 'detailing')).resolves.toBeTruthy();
  });

  it('unauthenticated request is 401, not 403', async () => {
    getUserMock.mockResolvedValue(null);
    await expect(requireModuleView(request, 'detailing')).rejects.toMatchObject({ status: 401 });
  });

  it('legacyRoles gates actions too', async () => {
    setRows([]);
    asUser('driver');
    await expect403(
      requireModuleAction(request, 'detailing', 'approve-reopen', { legacyRoles: ['cce'] }),
    );
  });

  it('canPerformAction defaults to allowed with no rows', async () => {
    setRows([]);
    expect(await canPerformAction('driver', 'detailing', 'approve-reopen')).toBe(true);
  });
});

describe('explicit rows beat mode defaults', () => {
  it('legacy: explicit deny revokes a module the legacyRoles list allows', async () => {
    setRows([{ role: 'cce', module: 'detailing', field_name: '__module__', can_edit: false }]);
    asUser('cce');
    await expect403(requireModuleView(request, 'detailing', { legacyRoles: ['cce'] }));
  });

  it('legacy: explicit grant opens a module the legacyRoles list excludes', async () => {
    setRows([{ role: 'wash_vendor', module: 'detailing', field_name: '__module__', can_edit: true }]);
    asUser('wash_vendor');
    await expect(
      requireModuleView(request, 'detailing', { legacyRoles: ['cce'] }),
    ).resolves.toBeTruthy();
  });

  it('legacy: explicit action deny beats the legacyRoles allow', async () => {
    setRows([
      { role: 'cce', module: 'detailing', field_name: '__action__:approve-reopen', can_edit: false },
    ]);
    asUser('cce');
    await expect403(
      requireModuleAction(request, 'detailing', 'approve-reopen', { legacyRoles: ['cce'] }),
    );
  });

  it('v2: explicit grant opens a sensitive action', async () => {
    setRows([
      V2_MARKER,
      { role: 'asset', module: 'detailing', field_name: '__module__', can_edit: true },
      { role: 'asset', module: 'detailing', field_name: '__action__:approve-reopen', can_edit: true },
    ]);
    asUser('asset');
    await expect(
      requireModuleAction(request, 'detailing', 'approve-reopen'),
    ).resolves.toBeTruthy();
  });

  it('v2: explicit deny closes a plain action the view grant would allow', async () => {
    setRows([
      V2_MARKER,
      { role: 'asset', module: 'detailing', field_name: '__module__', can_edit: true },
      { role: 'asset', module: 'detailing', field_name: '__action__:dispatch', can_edit: false },
    ]);
    asUser('asset');
    await expect403(requireModuleAction(request, 'detailing', 'dispatch'));
  });
});

describe('v2 mode — view and create deny-by-default', () => {
  it('denies the module with no rows, ignoring legacyRoles', async () => {
    setRows([V2_MARKER]);
    asUser('cce');
    await expect403(requireModuleView(request, 'detailing', { legacyRoles: ['cce'] }));
  });

  it('__module__ = 1 grants view but not create', async () => {
    setRows([
      V2_MARKER,
      { role: 'manager', module: 'analytics', field_name: '__module__', can_edit: true },
    ]);
    asUser('manager');
    await expect(requireModuleView(request, 'analytics')).resolves.toBeTruthy();
    await expect403(requireModuleCreate(request, 'analytics'));
  });

  it('__create__ = 1 grants creation', async () => {
    setRows([
      V2_MARKER,
      { role: 'cce', module: 'detailing', field_name: '__module__', can_edit: true },
      { role: 'cce', module: 'detailing', field_name: '__create__', can_edit: true },
    ]);
    asUser('cce');
    await expect(requireModuleCreate(request, 'detailing')).resolves.toBeTruthy();
  });
});

describe('v2 mode — action defaults by sensitivity', () => {
  it('plain action is allowed when the module is viewable', async () => {
    setRows([
      V2_MARKER,
      { role: 'cce', module: 'detailing', field_name: '__module__', can_edit: true },
    ]);
    expect(await canPerformAction('cce', 'detailing', 'dispatch')).toBe(true);
  });

  it('plain action is denied without module view', async () => {
    setRows([V2_MARKER]);
    expect(await canPerformAction('cce', 'detailing', 'dispatch')).toBe(false);
  });

  it('sensitive action is denied even with module view', async () => {
    setRows([
      V2_MARKER,
      { role: 'cce', module: 'detailing', field_name: '__module__', can_edit: true },
    ]);
    expect(await canPerformAction('cce', 'detailing', 'approve-reopen')).toBe(false);
  });

  it('unknown action key is treated as plain (not sensitive)', async () => {
    setRows([
      V2_MARKER,
      { role: 'cce', module: 'detailing', field_name: '__module__', can_edit: true },
    ]);
    expect(await canPerformAction('cce', 'detailing', 'not-in-catalog')).toBe(true);
  });
});

describe('super_admin bypass', () => {
  it('canPerformAction short-circuits without touching the DB', async () => {
    expect(await canPerformAction('super_admin', 'detailing', 'approve-reopen')).toBe(true);
    expect(getReadPoolMock).not.toHaveBeenCalled();
  });

  it('passes every helper in v2 mode with no grant rows', async () => {
    asUser('super_admin');
    await expect(requireModuleView(request, 'settings')).resolves.toBeTruthy();
    await expect(requireModuleCreate(request, 'settings')).resolves.toBeTruthy();
    await expect(requireModuleAction(request, 'accidents', 'close-mx')).resolves.toBeTruthy();
    expect(getReadPoolMock).not.toHaveBeenCalled();
  });

  it('bypasses even when a deny row names the role', async () => {
    setRows([
      V2_MARKER,
      { role: 'super_admin', module: 'detailing', field_name: '__module__', can_edit: false },
    ]);
    asUser('super_admin');
    await expect(requireModuleView(request, 'detailing')).resolves.toBeTruthy();
  });
});

describe('multi-role union', () => {
  it('v2: a grant on the second role opens the module', async () => {
    setRows([
      V2_MARKER,
      { role: 'finance', module: 'incentives', field_name: '__module__', can_edit: true },
    ]);
    asUser('driver', 'finance');
    await expect(requireModuleView(request, 'incentives')).resolves.toBeTruthy();
  });

  it('v2: a grant beats a deny held on another role', async () => {
    setRows([
      V2_MARKER,
      { role: 'ccr', module: 'detailing', field_name: '__module__', can_edit: false },
      { role: 'cce', module: 'detailing', field_name: '__module__', can_edit: true },
    ]);
    asUser('ccr', 'cce');
    await expect(requireModuleView(request, 'detailing')).resolves.toBeTruthy();
  });

  it('legacy: a deny on any held role blocks when no other role grants', async () => {
    setRows([{ role: 'ccr', module: 'detailing', field_name: '__module__', can_edit: false }]);
    asUser('ccr', 'driver');
    await expect403(requireModuleView(request, 'detailing', { legacyRoles: ['driver'] }));
  });

  it('legacy: legacyRoles passes when ANY held role is listed', async () => {
    setRows([]);
    asUser('driver', 'cce');
    await expect(
      requireModuleView(request, 'detailing', { legacyRoles: ['cce'] }),
    ).resolves.toBeTruthy();
  });

  it('sensitive-action grant on one role covers the union', async () => {
    setRows([
      V2_MARKER,
      { role: 'finance', module: 'customer-bills', field_name: '__action__:mark-paid', can_edit: true },
    ]);
    expect(await canPerformAction(['cce', 'finance'], 'customer-bills', 'mark-paid')).toBe(true);
    expect(await canPerformAction(['cce'], 'customer-bills', 'mark-paid')).toBe(false);
  });
});

describe('canViewModuleFor (non-throwing twin of requireModuleView)', () => {
  const user = (...roles: Role[]): AuthUser => ({ userId: 1, email: 'u@gbcr.test', role: roles[0], roles, branchId: null });

  it('super_admin bypasses without reading permissions', async () => {
    expect(await canViewModuleFor(user('super_admin'), 'customers')).toBe(true);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('legacy: default-allow, legacyRoles gate, explicit deny wins', async () => {
    setRows([{ role: 'cce', module: 'customers', field_name: '__module__', can_edit: false }]);
    expect(await canViewModuleFor(user('driver'), 'customers')).toBe(true);
    expect(await canViewModuleFor(user('driver'), 'vehicle-history', { legacyRoles: ['cce'] })).toBe(false);
    expect(await canViewModuleFor(user('cce'), 'vehicle-history', { legacyRoles: ['cce'] })).toBe(true);
    expect(await canViewModuleFor(user('cce'), 'customers')).toBe(false);
  });

  it('v2: deny-by-default, union across roles', async () => {
    setRows([V2_MARKER, { role: 'finance', module: 'detailing', field_name: '__module__', can_edit: true }]);
    expect(await canViewModuleFor(user('cce'), 'detailing', { legacyRoles: ['cce'] })).toBe(false);
    expect(await canViewModuleFor(user('cce', 'finance'), 'detailing')).toBe(true);
  });

  it('agrees with requireModuleView for the same inputs', async () => {
    setRows([]);
    asUser('driver');
    const allowed = await canViewModuleFor(user('driver'), 'detailing', { legacyRoles: ['cce'] });
    expect(allowed).toBe(false);
    await expect403(requireModuleView(request, 'detailing', { legacyRoles: ['cce'] }));
  });
});
