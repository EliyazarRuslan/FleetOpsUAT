// Shared plumbing for /api/pre-open/** (spec 2026-11-02 §9), copied from the
// damage billing wrapper: same-origin + JSON on writes, session (401), the
// feature flag + schema gate (404 — flag off means the surface does not exist,
// and no pool is touched), module view or the catalog action(s) the route
// needs (403), a per-user write rate limit (429), and one error mapping
// (PreopenError → its status/code/issues, AuthError → as is, anything else →
// 500 logged, never echoed). Every JSON response is no-store.
import type { NextRequest, NextResponse } from 'next/server';
import { AuthError, getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { PREOPEN_VIEW_ROLES, legacyRolesFor, type PreopenAction } from '@/lib/preopen/permissions';
import { checkRateLimit } from '@/lib/rate-limit';
import { canViewModuleFor, requirePrincipalAction } from '@/server/accessControl';
import { assertSameOrigin, requireJson, vendorJson } from '@/server/vendorPortal/guard';
import type { AuthUser } from '@/types/auth';
import { PreopenError } from './errors';
import { hasPreopenQcSchema } from './schema';

export const PREOPEN_MODULE = 'pre-open';

/** Writes: 60 per minute per user. */
export const WRITE_LIMIT = { max: 60, windowMs: 60_000 };

export const ok = (data: unknown, status = 200): NextResponse => vendorJson({ success: true, data }, { status });
export const fail = (status: number, error: string, extra: Record<string, unknown> = {}): NextResponse =>
  vendorJson({ success: false, error, ...extra }, { status });

/** Flag first: with it off, no pool is opened and the schema is never probed. */
export async function preopenSurfaceOn(): Promise<boolean> {
  return preopenQcEnabled() && hasPreopenQcSchema(await getReadPool());
}

/** No actions: module view. Otherwise passes when the user holds ANY of `actions`; else the last 403. */
async function requireAccess(user: AuthUser, actions: readonly PreopenAction[]): Promise<void> {
  if (actions.length === 0) {
    const legacyRoles = ['super_admin' as const, ...PREOPEN_VIEW_ROLES];
    if (await canViewModuleFor(user, PREOPEN_MODULE, { legacyRoles })) return;
    throw new AuthError('Insufficient permissions', 403);
  }
  let denied: unknown = new AuthError('Insufficient permissions', 403);
  for (const action of actions) {
    try {
      await requirePrincipalAction(user, PREOPEN_MODULE, action, { legacyRoles: legacyRolesFor(action) });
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
  if (error instanceof PreopenError) {
    return fail(error.status, error.message, {
      ...error.extra, code: error.code, ...(error.issues ? { issues: error.issues } : {}),
    });
  }
  console.error(`[preopen] ${label} failed:`, error);
  return fail(500, 'Something went wrong — try again');
}

export interface RouteOptions {
  /** Any one of these catalog actions on `pre-open`; empty = module view only. */
  actions: readonly PreopenAction[];
  /** Mutating route: same-origin + JSON guard and the write rate limit. */
  write?: boolean;
}

type Handler = (user: AuthUser) => Promise<NextResponse>;

async function rateLimited(user: AuthUser): Promise<NextResponse | null> {
  const limit = await checkRateLimit(`preopen-write:${user.userId}`, WRITE_LIMIT);
  if (limit.allowed) return null;
  const res = fail(429, 'Too many requests — try again shortly', { code: 'RATE_LIMITED' });
  res.headers.set('Retry-After', String(Math.max(1, Math.ceil(limit.resetIn / 1000))));
  return res;
}

/** Guards → session → flag/schema → view or action(s) → rate limit → handler, with the shared error mapping. */
export async function preopenRoute(request: NextRequest, label: string, opts: RouteOptions, handler: Handler): Promise<NextResponse> {
  try {
    if (opts.write) {
      const guard = assertSameOrigin(request) ?? requireJson(request);
      if (guard) return guard;
    }
    const user = await getUserFromRequest(request);
    if (!user) return fail(401, 'Not authenticated');
    if (!(await preopenSurfaceOn())) return fail(404, 'Not found');
    await requireAccess(user, opts.actions);
    if (opts.write) {
      const limited = await rateLimited(user);
      if (limited) return limited;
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

/** The staff caller as a pre-open actor (assignable to `PreopenActor`). */
export interface StaffActor {
  userId: number;
  email: string;
  fullName?: string;
}

export const actorOf = (user: AuthUser): StaffActor =>
  ({ userId: user.userId, email: user.email, fullName: user.fullName });
