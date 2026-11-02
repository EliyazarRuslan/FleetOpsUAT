/**
 * Shared HTTP plumbing for the AI provider admin routes: the gate, the
 * probe rate limit, outcome → response and error mapping. Errors are logged
 * through redactSecrets and never echo request bodies.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { requireModuleAction } from '@/server/accessControl';
import type { AuthUser } from '@/types/auth';
import type { Outcome } from './providerAdmin';
import { AiTablesMissingError } from './providerRepo';
import { redactSecrets } from './redact';

export const AI_SETTINGS_MODULE = 'settings';
export const AI_SETTINGS_ACTION = 'ai-providers';

/** super_admin bypass; sensitive action → deny-by-default in v2; super_admin-only in legacy mode. */
export function requireAiProvidersAdmin(request: NextRequest): Promise<AuthUser> {
  return requireModuleAction(request, AI_SETTINGS_MODULE, AI_SETTINGS_ACTION, { legacyRoles: ['super_admin'] });
}

/** Applied to every route that triggers a live probe (create, update, test). */
export async function probeRateLimited(user: AuthUser): Promise<NextResponse | null> {
  const limit = await checkRateLimit(`ai-providers:test:${user.userId}`);
  if (limit.allowed) return null;
  return NextResponse.json(
    { success: false, error: 'Too many connection tests. Try again shortly.' },
    { status: 429, headers: { 'Retry-After': String(Math.ceil(limit.resetIn / 1000)) } },
  );
}

export function outcomeResponse<T>(outcome: Outcome<T>): NextResponse {
  if (!('error' in outcome)) {
    return NextResponse.json({ success: true, data: outcome.data }, { status: outcome.status });
  }
  return NextResponse.json(
    { success: false, error: outcome.error, ...(outcome.data ? { data: outcome.data } : {}) },
    { status: outcome.status },
  );
}

export async function readJson(request: NextRequest): Promise<unknown> {
  return request.json().catch(() => {
    throw new z.ZodError([{ code: 'custom', path: [], message: 'Invalid JSON body', input: undefined }]);
  });
}

export function badRequest(message: string): NextResponse {
  return NextResponse.json({ success: false, error: message }, { status: 400 });
}

export function errorResponse(error: unknown, label: string, fallback: string): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  }
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const field = issue?.path?.length ? `${issue.path.join('.')}: ` : '';
    return badRequest(`${field}${issue?.message ?? 'Invalid request body'}`);
  }
  if (error instanceof AiTablesMissingError) {
    return NextResponse.json({ success: false, error: error.message }, { status: 409 });
  }
  console.error(`[settings/ai-providers ${label}]`, redactSecrets(error instanceof Error ? `${error.name}: ${error.message}` : String(error)));
  return NextResponse.json({ success: false, error: fallback }, { status: 500 });
}
