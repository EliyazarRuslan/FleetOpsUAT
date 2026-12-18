/**
 * Shared plumbing for the dashboard agreement-signing routes: access check,
 * flag/schema gate (404 when off), the job's active signing, and one error
 * mapping so every route answers the same way.
 */
import { after, NextResponse, type NextRequest } from 'next/server';
import { ZodError } from 'zod';
import { AuthError } from '@/lib/auth';
import type { AuthUser } from '@/types/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { requireModuleAction, requireModuleView } from '@/server/accessControl';
import { agreementSigningEnabled } from '@/lib/agreementSigning/flag';
import { agreementSigningReady } from './schema';
import { getActiveForJob } from './store';
import { SigningError, type SigningRow } from './types';

/** Same desks that may upload job attachments (attachments/route.ts). */
export const SIGNING_ROLES = [
  'super_admin', 'branch_manager', 'cce', 'customer_service', 'traffic_controller',
] as const;
const VOID_ROLES = ['super_admin', 'branch_manager'] as const;

export type SigningAccess = 'view' | 'upload' | 'void';
type JobParams = { id: string };
export type SigningContext = { user: AuthUser; jobId: string; pool: sql.ConnectionPool };

export const notFound = (error = 'Not found') =>
  NextResponse.json({ success: false, error }, { status: 404 });

function authorize(request: NextRequest, access: SigningAccess) {
  if (access === 'view') return requireModuleView(request, 'detailing');
  if (access === 'void') {
    return requireModuleAction(request, 'detailing', 'void-agreement', { legacyRoles: [...VOID_ROLES] });
  }
  return requireModuleAction(request, 'detailing', 'upload-attachment', { legacyRoles: [...SIGNING_ROLES] });
}

export function signingErrorResponse(error: unknown, tag: string): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return NextResponse.json({ success: false, error: error.issues[0]?.message ?? 'Invalid body' }, { status: 400 });
  }
  if (error instanceof SigningError) {
    return NextResponse.json({ success: false, code: error.code, error: error.code }, { status: 409 });
  }
  console.error(`[agreement-signing] ${tag}`, error);
  return NextResponse.json({ success: false, error: 'Agreement signing request failed' }, { status: 500 });
}

/** Runs `handler` only when the caller may act, and the feature is on and installed. */
export async function signingRoute<P extends JobParams>(
  request: NextRequest, { params }: { params: Promise<P> }, access: SigningAccess, tag: string,
  handler: (ctx: SigningContext & { params: P }) => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    const user = await authorize(request, access);
    if (!agreementSigningEnabled()) return notFound();
    const pool = access === 'view' ? await getReadPool() : await getPool();
    if (!(await agreementSigningReady(pool))) return notFound();
    const resolved = await params;
    return await handler({ user, jobId: resolved.id, pool, params: resolved });
  } catch (error) {
    return signingErrorResponse(error, tag);
  }
}

/** The job's one active signing, or a 404 response. */
export async function activeOr404(ctx: SigningContext): Promise<SigningRow | NextResponse> {
  const active = await getActiveForJob(ctx.pool, ctx.jobId);
  return active ?? notFound('No active signing for this job');
}

/** Work after the response; falls back to a detached promise outside a request scope. */
export function runAfter(task: () => Promise<unknown>): void {
  const guarded = () => task().catch(error => console.error('[agreement-signing] background task failed', error));
  try {
    after(guarded);
  } catch {
    void guarded();
  }
}

export async function readJson(request: NextRequest): Promise<unknown> {
  return request.json().catch(() => null);
}
