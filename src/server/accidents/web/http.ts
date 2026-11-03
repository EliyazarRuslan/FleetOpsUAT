// Shared plumbing for the staff incident routes (/api/accidents/incidents/**,
// spec 2026-10-23 §5): module view (401 / 403), the feature flag + schema gate
// (404 — flag off means the surface does not exist), the catalog action the
// route needs (403), and one error mapping (AccidentError → its status/code,
// a missing PII key → 503, anything else → 500 logged, never echoed).
import type { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { ACCIDENT_MANAGEMENT_GRANTS, type AccidentManagementAction } from '@/lib/accidents/permissions';
import { requireModuleView, requirePrincipalAction } from '@/server/accessControl';
import { checkRateLimit } from '@/lib/rate-limit';
import { PiiKeyError } from '@/server/pii/nricCrypto';
import { UnsupportedImageError } from '@/server/vehicleCondition/stamp';
import type { AuthUser, Role } from '@/types/auth';
import { AccidentError } from '../errors';
import { ACCIDENT_ROLES } from '../lifecyclePermissions';
import { accidentSurfaceOn, fail } from '../mobile/http';
import type { Actor } from '../txn';

export { fail, jsonBody, ok } from '../mobile/http';

/** Legacy-mode fallback per action = the roles the M1 seed grants it. */
export function legacyRolesFor(action: AccidentManagementAction): Role[] {
  return ['super_admin', ...ACCIDENT_MANAGEMENT_GRANTS.filter((g) => g.action === action).map((g) => g.role)];
}

export const staffActor = (user: AuthUser): Actor => ({ userId: user.userId });

export function webErrorResponse(error: unknown, label: string): NextResponse {
  if (error instanceof AuthError) return fail(error.status, error.message);
  if (error instanceof AccidentError) {
    return fail(error.status, error.message, { code: error.code, ...(error.issues ? { issues: error.issues } : {}) });
  }
  if (error instanceof UnsupportedImageError) return fail(415, error.message, { code: 'UNSUPPORTED' });
  if (error instanceof PiiKeyError) {
    console.error(`[accidents web] ${label}: PII key not configured`);
    return fail(503, 'Accident statements are not set up on this server yet', { code: 'NOT_CONFIGURED' });
  }
  console.error(`[accidents web] ${label} failed:`, error);
  return fail(500, 'Something went wrong — try again');
}

type Handler = (user: AuthUser) => Promise<NextResponse>;

/** Module view → flag/schema gate → catalog action (when given) → handler, with the shared error mapping. */
export async function staffAccidentRoute(
  request: NextRequest, label: string, action: AccidentManagementAction | null, handler: Handler,
): Promise<NextResponse> {
  try {
    const user = await requireModuleView(request, 'accidents', { legacyRoles: ACCIDENT_ROLES });
    if (!(await accidentSurfaceOn())) return fail(404, 'Not found');
    if (action) await requirePrincipalAction(user, 'accidents', action, { legacyRoles: legacyRolesFor(action) });
    return await handler(user);
  } catch (error) {
    return webErrorResponse(error, label);
  }
}

/** True when the staff user holds `action` (legacy fallback = the seed grants). */
export async function staffMay(user: AuthUser, action: AccidentManagementAction): Promise<boolean> {
  try {
    await requirePrincipalAction(user, 'accidents', action, { legacyRoles: legacyRolesFor(action) });
    return true;
  } catch (error) {
    if (error instanceof AuthError) return false;
    throw error;
  }
}

/** 429 with Retry-After when the staff user is over `rule` for `bucket`, else null. */
export async function staffRateLimited(bucket: string, userId: number, rule: { max: number; windowMs: number }): Promise<NextResponse | null> {
  const limit = await checkRateLimit(`web-accident-${bucket}:${userId}`, rule);
  if (limit.allowed) return null;
  const res = fail(429, 'Too many requests — try again shortly', { code: 'RATE_LIMITED' });
  res.headers.set('Retry-After', String(Math.max(1, Math.ceil(limit.resetIn / 1000))));
  return res;
}

/** Route ids are server ids (`c<time36><hex>`); anything else is a 404 before any read. */
const SERVER_ID = /^c[a-z0-9]{8,60}$/;

export function assertServerId(...ids: string[]): void {
  if (!ids.every((id) => SERVER_ID.test(id))) throw new AccidentError('NOT_FOUND', 'Not found');
}
