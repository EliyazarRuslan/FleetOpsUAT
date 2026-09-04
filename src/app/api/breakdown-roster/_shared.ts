import { NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import type { Role } from '@/types/auth';
import { RosterInputError } from '@/server/breakdownRoster/errors';

/** Access-catalog module every /api/breakdown-roster route is gated on. */
export const MODULE = 'breakdown-roster';

/** Pre-v2 fallbacks (legacy mode only — v2 reads fc_field_permissions). */
export const VIEW_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'customer_service', 'recovery_team'];
export const WRITE_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce'];
export const RATES_ROLES: Role[] = ['super_admin'];

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a yyyy-mm-dd date');
export const monthKey = z.string().regex(/^\d{4}-\d{2}$/, 'Expected a yyyy-mm month');
/** mobile_users.id (NVARCHAR(100)). */
export const crewUserId = z.string().trim().min(1).max(100);

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ success: true, data }, { status });
}

export function badRequest(message: string): NextResponse {
  return NextResponse.json({ success: false, error: message }, { status: 400 });
}

/** First zod issue as a 400 — every route validates at the boundary. */
export function invalid(error: z.ZodError): NextResponse {
  return badRequest(error.issues[0]?.message ?? 'Invalid request');
}

/** Uniform catch block: auth → its status, bad input → 400, else 500. */
export function fail(tag: string, err: unknown): NextResponse {
  if (err instanceof AuthError) {
    return NextResponse.json({ success: false, error: err.message }, { status: err.status });
  }
  if (err instanceof RosterInputError) return badRequest(err.message);
  console.error(`[breakdown-roster ${tag}]`, err);
  return NextResponse.json({ success: false, error: 'Request failed' }, { status: 500 });
}
