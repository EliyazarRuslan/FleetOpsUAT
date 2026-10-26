// Shared responses for Settings → Damage rate card (spec 2026-10-26 §9:
// super_admin settings rule). All JSON is no-store.
import type { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { vendorJson } from '@/server/vendorPortal/guard';

export const fail = (error: string, status: number): NextResponse => vendorJson({ success: false, error }, { status });

/** Flag off or schema missing: the feature does not exist yet. */
export const notFound = (): NextResponse => fail('Damage billing is not enabled', 404);

export function errorResponse(error: unknown, tag: string): NextResponse {
  if (error instanceof AuthError) return fail(error.message, error.status);
  console.error(`[settings damage-rates ${tag}]`, error);
  return fail('The rate card is unavailable right now — try again shortly', 503);
}
