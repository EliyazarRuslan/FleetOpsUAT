// Shared plumbing for /api/mobile/accidents/**: mobile auth (401), the feature
// flag + schema gate (404 — flag off means the surface does not exist), the
// catalog action a write needs (403; every write is accidents:report-create —
// reads stay ownership-only), and one error mapping (AccidentError → its status/code/issues, a missing PII key
// → 503, anything else → 500 logged, never echoed).
import { NextResponse, type NextRequest } from 'next/server';
import type { MobileUser } from '@prisma/client';
import { getReadPool } from '@/lib/db';
import { accidentSasEnabled } from '@/lib/accidents/flag';
import type { AccidentManagementAction } from '@/lib/accidents/permissions';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { canPerformAction } from '@/server/accessControl';
import { PiiKeyError } from '@/server/pii/nricCrypto';
import { UnsupportedImageError } from '@/server/vehicleCondition/stamp';
import { AccidentError } from '../errors';
import { hasAccidentManagementSchema } from '../schema';

export const fail = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ success: false, error, ...extra }, { status });

export const ok = (data: unknown, status = 200) => NextResponse.json({ success: true, data }, { status });

export async function accidentSurfaceOn(): Promise<boolean> {
  return accidentSasEnabled() && hasAccidentManagementSchema(await getReadPool());
}

export function errorResponse(error: unknown, label: string): NextResponse {
  if (error instanceof AccidentError) {
    return fail(error.status, error.message, { code: error.code, ...(error.issues ? { issues: error.issues } : {}) });
  }
  if (error instanceof UnsupportedImageError) return fail(415, error.message, { code: 'UNSUPPORTED' });
  if (error instanceof PiiKeyError) {
    console.error(`[mobile accidents] ${label}: PII key not configured`);
    return fail(503, 'Accident reporting is not set up on this server yet', { code: 'NOT_CONFIGURED' });
  }
  console.error(`[mobile accidents] ${label} failed:`, error);
  return fail(500, 'Something went wrong — try again');
}

type Handler = (user: MobileUser) => Promise<NextResponse>;

/** Auth → flag/schema gate → catalog action (writes) → handler, with the shared error mapping. */
export async function mobileAccidentRoute(
  request: NextRequest, label: string, handler: Handler, action: AccidentManagementAction | null = null,
): Promise<NextResponse> {
  try {
    const user = await getMobileUserFromRequest(request);
    if (!user) return fail(401, 'Unauthorized');
    if (!(await accidentSurfaceOn())) return fail(404, 'Not found');
    if (action && !(await canPerformAction(user.role, 'accidents', action))) {
      return fail(403, 'You cannot change accident statements', { code: 'FORBIDDEN' });
    }
    return await handler(user);
  } catch (error) {
    return errorResponse(error, label);
  }
}

export interface RateRule {
  max: number;
  windowMs: number;
}

/** 429 with Retry-After when the caller is over `rule` for `bucket`, else null. */
export async function rateLimited(bucket: string, userId: string, rule: RateRule): Promise<NextResponse | null> {
  const limit = await checkRateLimit(`mobile-accident-${bucket}:${userId}`, rule);
  if (limit.allowed) return null;
  const res = fail(429, 'Too many requests — try again shortly', { code: 'RATE_LIMITED' });
  res.headers.set('Retry-After', String(Math.max(1, Math.ceil(limit.resetIn / 1000))));
  return res;
}

/** JSON body or null (never throws). */
export async function jsonBody(request: NextRequest): Promise<unknown> {
  return request.json().catch(() => null);
}
