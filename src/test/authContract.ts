import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Reusable API authorization contract-test harness.
 *
 * Every gated route handler shares the same authorization skeleton: reject the
 * anonymous caller (401), reject the authenticated-but-unauthorized caller
 * (403), and let the authorized caller and super_admin through. This harness
 * drives that matrix against a route module's exported handler so each route
 * only has to declare which seam gates it.
 *
 * It does NOT auto-mock anything. Callers `vi.mock('@/lib/auth', …)` and
 * `vi.mock('@/server/fieldPermissions', …)` in the usual repo style (see
 * src/app/api/vehicle-availability/route.test.ts) and hand the resulting mock
 * handles to {@link runAuthContract}. The harness only sets return values on
 * those handles per scenario and asserts the response status.
 *
 * Three gate kinds, matching how the routes actually guard themselves:
 * - `auth`       — `getUserFromRequest` null-check only. Anonymous → 401, any
 *                  authenticated caller passes (no role/permission gate).
 * - `role`       — `requireRole` throws AuthError(401)/AuthError(403).
 * - `permission` — `getUserFromRequest` + `canViewModule` / `canCreateInModule`
 *                  / `canEditField` / `filterEditableFields` deny → 403.
 *
 * Combined routes (requireRole AND a permission check) are covered by `role`:
 * the role gate fires first, so the anonymous/wrong scenarios still resolve to
 * 401/403 regardless of the permission mocks.
 */

export type RouteHandler = (
  req: NextRequest,
  ctx: { params: Promise<Record<string, string>> },
) => Promise<Response>;

export type Gate = 'auth' | 'role' | 'permission';

/** The auth/permission mock handles a caller wires via `vi.mock`. */
export interface AuthContractHandles {
  /** `@/lib/auth` getUserFromRequest mock. Required for `auth`/`permission`. */
  getUserFromRequest?: Mock;
  /** `@/lib/auth` requireRole mock. Required for `role`. */
  requireRole?: Mock;
  /** The AuthError class the mocked `@/lib/auth` exposes (status-bearing). */
  AuthError: new (message: string, status: number) => Error;
  /** `@/server/fieldPermissions` mocks — provide whichever the route uses. */
  canViewModule?: Mock;
  canCreateInModule?: Mock;
  canEditField?: Mock;
  filterEditableFields?: Mock;
}

export interface RouteCase {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** URL path, used both to build the NextRequest and to name the test. */
  path: string;
  handler: RouteHandler;
  gate: Gate;
  /** JSON body for POST/PATCH/DELETE. Must be valid enough to reach the gate
   *  when the route validates before the permission check. */
  body?: unknown;
  /** Querystring params for GET-style routes. */
  query?: Record<string, string>;
  /** Dynamic route params (`[id]`, `[key]`) — passed as `ctx.params`. */
  params?: Record<string, string>;
  /** Role the route should accept. Defaults to `super_admin`. */
  correctRole?: string;
  /** Role the route should reject with 403. Defaults to `driver`. */
  wrongRole?: string;
}

const DEFAULT_CORRECT_ROLE = 'super_admin';
const DEFAULT_WRONG_ROLE = 'driver';

/**
 * A minimal chainable mssql pool mock: `request().input(…).query(…)` resolves
 * to an empty recordset with zero rows affected. Enough for a gated handler to
 * run past its auth check without a real database. Callers can reuse this for
 * both `getPool` and `getReadPool`, or override with their own.
 */
export function makeAuthContractPool() {
  return {
    request: vi.fn(() => {
      const ctx: {
        input: ReturnType<typeof vi.fn>;
        query: ReturnType<typeof vi.fn>;
      } = {
        input: vi.fn(() => ctx),
        query: vi.fn(async () => ({ recordset: [], rowsAffected: [0] })),
      };
      return ctx;
    }),
  };
}

/** Build a NextRequest for a route case. */
export function buildNextRequest(c: RouteCase): NextRequest {
  const url = new URL(`http://localhost${c.path}`);
  if (c.query) {
    for (const [k, v] of Object.entries(c.query)) url.searchParams.set(k, v);
  }
  const init: { method: string; headers?: Record<string, string>; body?: string } = {
    method: c.method,
  };
  if (c.method !== 'GET' && c.body !== undefined) {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(c.body);
  }
  return new NextRequest(url, init);
}

type Scenario = 'anonymous' | 'authenticated' | 'wrong' | 'correct' | 'super_admin';

function userFor(role: string) {
  return { userId: 1, email: `${role}@example.com`, role, roles: [role] };
}

/**
 * Set every auth/permission handle to a consistent state for one scenario.
 * Setting all handles every time avoids leaking implementations between tests
 * (mockResolvedValue survives clearAllMocks), so no scenario sees stale state.
 */
function applyScenario(
  h: AuthContractHandles,
  scenario: Scenario,
  correctRole: string,
  wrongRole: string,
): void {
  const perms = [h.canViewModule, h.canCreateInModule, h.canEditField];
  const setPerms = (allow: boolean) => {
    for (const p of perms) p?.mockResolvedValue(allow);
    h.filterEditableFields?.mockImplementation(
      async (_r: unknown, _m: unknown, fields: Record<string, string>) =>
        allow
          ? { allowed: fields, denied: [] }
          : { allowed: {}, denied: Object.keys(fields ?? {}) },
    );
  };

  switch (scenario) {
    case 'anonymous':
      h.getUserFromRequest?.mockResolvedValue(null);
      h.requireRole?.mockRejectedValue(new h.AuthError('Not authenticated', 401));
      setPerms(false);
      break;
    case 'wrong':
      h.getUserFromRequest?.mockResolvedValue(userFor(wrongRole));
      h.requireRole?.mockRejectedValue(
        new h.AuthError('Insufficient permissions', 403),
      );
      setPerms(false);
      break;
    case 'authenticated':
    case 'correct':
      h.getUserFromRequest?.mockResolvedValue(userFor(correctRole));
      h.requireRole?.mockResolvedValue(userFor(correctRole));
      setPerms(true);
      break;
    case 'super_admin':
      h.getUserFromRequest?.mockResolvedValue(userFor('super_admin'));
      h.requireRole?.mockResolvedValue(userFor('super_admin'));
      setPerms(true);
      break;
  }
}

async function invoke(c: RouteCase): Promise<Response> {
  const req = buildNextRequest(c);
  // Always hand the handler a ctx; non-dynamic routes simply ignore it.
  return c.handler(req, { params: Promise.resolve(c.params ?? {}) });
}

function label(c: RouteCase): string {
  return `${c.method} ${c.path}`;
}

/**
 * Register the authorization contract matrix for a set of route cases.
 *
 * Call inside a test file after wiring the mocks. Each case becomes its own
 * `describe` with an `it` per applicable scenario.
 */
export function runAuthContract(
  groupName: string,
  handles: AuthContractHandles,
  cases: RouteCase[],
): void {
  describe(groupName, () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    for (const c of cases) {
      const correctRole = c.correctRole ?? DEFAULT_CORRECT_ROLE;
      const wrongRole = c.wrongRole ?? DEFAULT_WRONG_ROLE;

      describe(label(c), () => {
        it('rejects the anonymous caller with 401', async () => {
          applyScenario(handles, 'anonymous', correctRole, wrongRole);
          const res = await invoke(c);
          expect(res.status).toBe(401);
        });

        if (c.gate === 'auth') {
          it('admits any authenticated caller (no role gate)', async () => {
            applyScenario(handles, 'authenticated', correctRole, wrongRole);
            const res = await invoke(c);
            expect([401, 403]).not.toContain(res.status);
          });
          return;
        }

        it('rejects an authenticated caller lacking the role/permission with 403', async () => {
          applyScenario(handles, 'wrong', correctRole, wrongRole);
          const res = await invoke(c);
          expect(res.status).toBe(403);
        });

        it(`admits the authorized caller (${correctRole})`, async () => {
          applyScenario(handles, 'correct', correctRole, wrongRole);
          const res = await invoke(c);
          expect([401, 403]).not.toContain(res.status);
        });

        it('admits super_admin', async () => {
          applyScenario(handles, 'super_admin', correctRole, wrongRole);
          const res = await invoke(c);
          expect([401, 403]).not.toContain(res.status);
        });
      });
    }
  });
}
