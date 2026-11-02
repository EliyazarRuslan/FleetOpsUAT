// Shared plumbing for /api/damage-assessments/** (spec 2026-10-26 §9, §10):
// same-origin + JSON on writes, session (401), the feature flag + schema gate
// (404 — flag off means the surface does not exist), the catalog action(s)
// the route needs (403), a per-user write rate limit (429), and one error
// mapping (DamageBillingError → its status/code/issues, anything else → 500
// logged, never echoed). Every JSON response is no-store (customer data).
import type { NextRequest, NextResponse } from 'next/server';
import { AuthError, getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { damageBillingEnabled } from '@/lib/damageBilling/flag';
import { DAMAGE_BILLING_GRANTS, type DamageBillingAction } from '@/lib/damageBilling/permissions';
import { checkRateLimit } from '@/lib/rate-limit';
import { requirePrincipalAction } from '@/server/accessControl';
import { assertSameOrigin, requireJson, vendorJson } from '@/server/vendorPortal/guard';
import type { AuthUser, Role } from '@/types/auth';
import { DamageBillingError } from './errors';
import { hasDamageBillingSchema } from './schema';

export const VEHICLE_CHECKS_MODULE = 'vehicle-checks';

/** Writes: 60 per minute per user (saves are frequent while a CCE edits lines). */
export const WRITE_LIMIT = { max: 60, windowMs: 60_000 };

export const ok = (data: unknown, status = 200): NextResponse => vendorJson({ success: true, data }, { status });
export const fail = (status: number, error: string, extra: Record<string, unknown> = {}): NextResponse =>
  vendorJson({ success: false, error, ...extra }, { status });

/** Legacy-mode fallback per action = the roles the M1 seed grants it. */
export function legacyRolesFor(action: DamageBillingAction): Role[] {
  return ['super_admin', ...DAMAGE_BILLING_GRANTS.filter((g) => g.action === action).map((g) => g.role)];
}

export async function damageSurfaceOn(): Promise<boolean> {
  return damageBillingEnabled() && hasDamageBillingSchema(await getReadPool());
}

/** Passes when the user holds ANY of `actions`; else the last 403. */
async function requireAnyAction(user: AuthUser, actions: readonly DamageBillingAction[]): Promise<void> {
  let denied: unknown = new AuthError('Insufficient permissions', 403);
  for (const action of actions) {
    try {
      await requirePrincipalAction(user, VEHICLE_CHECKS_MODULE, action, { legacyRoles: legacyRolesFor(action) });
      return;
    } catch (error) {
      if (!(error instanceof AuthError)) throw error;
      denied = error;
    }
  }
  throw denied;
}

export function errorResponse(error: unknown, label: string): NextResponse {
  if (error instanceof AuthError) return fail(error.status, error.message);
  if (error instanceof DamageBillingError) {
    return fail(error.status, error.message, {
      ...error.extra, code: error.code, ...(error.issues ? { issues: error.issues } : {}),
    });
  }
  console.error(`[damage-assessments] ${label} failed:`, error);
  return fail(500, 'Something went wrong — try again');
}

export interface RouteOptions {
  /** Any one of these catalog actions on vehicle-checks. */
  actions: readonly DamageBillingAction[];
  /** Mutating route: same-origin + JSON guard and the write rate limit. */
  write?: boolean;
}

type Handler = (user: AuthUser) => Promise<NextResponse>;

/** Guards → session → flag/schema → action(s) → rate limit → handler, with the shared error mapping. */
export async function damageRoute(request: NextRequest, label: string, opts: RouteOptions, handler: Handler): Promise<NextResponse> {
  try {
    if (opts.write) {
      const guard = assertSameOrigin(request) ?? requireJson(request);
      if (guard) return guard;
    }
    const user = await getUserFromRequest(request);
    if (!user) return fail(401, 'Not authenticated');
    if (!(await damageSurfaceOn())) return fail(404, 'Not found');
    await requireAnyAction(user, opts.actions);
    if (opts.write) {
      const limit = await checkRateLimit(`damage-assess-write:${user.userId}`, WRITE_LIMIT);
      if (!limit.allowed) {
        const res = fail(429, 'Too many requests — try again shortly', { code: 'RATE_LIMITED' });
        res.headers.set('Retry-After', String(Math.max(1, Math.ceil(limit.resetIn / 1000))));
        return res;
      }
    }
    return await handler(user);
  } catch (error) {
    return errorResponse(error, label);
  }
}

/** JSON body or null (never throws). */
export const jsonBody = (request: NextRequest): Promise<unknown> => request.json().catch(() => null);

/** First zod issue as a 400 with every issue attached. */
export function invalid(issues: readonly { path: PropertyKey[]; message: string }[]): NextResponse {
  return fail(400, issues[0]?.message ?? 'Invalid request', {
    code: 'INVALID',
    issues: issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message })),
  });
}

export const actorOf = (user: AuthUser) => ({ userId: user.userId, email: user.email, fullName: user.fullName });
