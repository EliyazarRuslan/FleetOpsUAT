// Shared HTTP plumbing for the Same Trip office routes.
import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { SameTripError, type SameTripErrorCode } from './store';
import type { Role } from '@/types/auth';

export const SAME_TRIP_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce'];

export const requireSameTripEdit = (request: NextRequest) =>
  requireModuleAction(request, 'incentives', 'ccr-amend', { legacyRoles: SAME_TRIP_ROLES });

export const unavailable = (): NextResponse =>
  NextResponse.json(
    { success: false, code: 'SAME_TRIP_UNAVAILABLE', error: 'Same trip is not set up yet.' },
    { status: 409 },
  );

const MESSAGES: Record<SameTripErrorCode, string> = {
  NOT_FOUND: 'Job not found.',
  SELF: 'A job cannot be linked to itself.',
  OTHER_COMPANY: 'Only jobs of the same company can be one trip.',
  CANCELLED: 'A cancelled job cannot be part of a trip.',
  CAP: 'A trip can hold up to 4 jobs.',
  UNAVAILABLE: 'Same trip is not set up yet.',
};

/** Auth + Same Trip store errors to responses; null when the error is not ours. */
export function errorResponse(err: unknown): NextResponse | null {
  if (err instanceof AuthError) {
    return NextResponse.json({ success: false, error: err.message }, { status: err.status });
  }
  if (err instanceof SameTripError) {
    if (err.code === 'UNAVAILABLE') return unavailable();
    const status = err.code === 'NOT_FOUND' ? 404 : 409;
    return NextResponse.json({ success: false, code: err.code, error: MESSAGES[err.code] }, { status });
  }
  return null;
}
