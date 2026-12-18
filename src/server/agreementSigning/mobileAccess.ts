/**
 * Plumbing for the phone's agreement-signing routes: mobile sign-in, the
 * flag/schema gate (404 when off), job access (foreign jobs read as 404) and
 * whether the caller may take the signature now.
 *
 * May sign = the caller holds an Open Rental or Open-Close pair on the job that
 * is still open (not completed, not unsuccessful). A delivered pair stays open:
 * after a void or a late upload the CCR can still collect the signature while
 * the visit is open. Without explicit handover legs, job access and status govern.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import type { MobileUser } from '@/lib/mobile/types';
import { getPool, getReadPool, sql } from '@/lib/db';
import { agreementSigningEnabled } from '@/lib/agreementSigning/flag';
import { canSignAgreement, type SigningJob } from '@/lib/agreementSigning/eligibility';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { callerJobAccess } from '@/server/mobile/jobAssignment';
import { pairIsMine } from '@/server/recoveries/recoveryStartGate';
import { notFound, signingErrorResponse } from './routeKit';
import { agreementSigningReady } from './schema';
import { SigningError, type SigningRow } from './types';

type Pool = sql.ConnectionPool;
export type MobileSigningAccess = { jobId: string; canSign: boolean };
export type MobileSigningContext = { mobileUser: MobileUser; pool: Pool; access: MobileSigningAccess };

const validJobId = (id: string) => id.length >= 1 && id.length <= 100;

/** Null when the job is missing or not the caller's (the route answers 404). */
export async function mobileSigningAccess(
  pool: Pool, jobId: string, mobileUser: MobileUser,
): Promise<MobileSigningAccess | null> {
  if ((await callerJobAccess(pool, jobId, mobileUser)) !== 'OK') return null;
  const res = await pool.request().input('id', sql.NVarChar(100), jobId)
    .query<SigningJob & { workshop_scopes: string | null }>(
      `SELECT workshop_scopes, job_type AS jobType, job_scope AS jobScope, time_slot AS timeSlot, status
       FROM fc_detailing_jobs WHERE id = @id`,
    );
  const job = res.recordset[0];
  if (!job) return null;
  const pairs = normalizeWorkshopScopes(job.workshop_scopes);
  const name = (mobileUser.fullName ?? '').trim().toLowerCase();
  const email = (mobileUser.email ?? '').trim().toLowerCase();
  const canSign = canSignAgreement(job, pairs, p => pairIsMine(p, name, email));
  return { jobId, canSign };
}

/**
 * Why a sign or unable may not land on `row`, checked before any slow work so a
 * queued replay gets a final answer instead of waiting on its signature image.
 * Same order as the store's locked check (store.ts recordMobile).
 */
export function mobileStateError(row: SigningRow, originalSha256: string): SigningError | null {
  if (row.status === 'replaced' || row.originalSha256.trim().toLowerCase() !== originalSha256.toLowerCase()) {
    return new SigningError('AGREEMENT_SIGN_REPLACED');
  }
  if (row.status === 'voided') return new SigningError('AGREEMENT_SIGN_VOIDED');
  if (row.status === 'signed') return new SigningError('AGREEMENT_SIGN_ALREADY_SIGNED');
  if (row.status !== 'awaiting') return new SigningError('AGREEMENT_SIGN_BAD_STATE');
  return null;
}

export const mobileFail = (error: string, status: number, code?: string) =>
  NextResponse.json({ success: false, error, ...(code ? { code } : {}) }, { status });

/** Runs `handler` for a signed-in caller on their own job, with the feature on and installed. */
export async function mobileSigningRoute<P extends { id: string }>(
  request: NextRequest, { params }: { params: Promise<P> }, mode: 'read' | 'write', tag: string,
  handler: (ctx: MobileSigningContext & { params: P }) => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return mobileFail('Unauthorized', 401);
    if (!agreementSigningEnabled()) return notFound();
    const resolved = await params;
    if (!validJobId(resolved.id)) return notFound('Job not found');
    const pool = mode === 'read' ? await getReadPool() : await getPool();
    if (!(await agreementSigningReady(pool))) return notFound();
    const access = await mobileSigningAccess(pool, resolved.id, mobileUser);
    if (!access) return notFound('Job not found');
    return await handler({ mobileUser, pool, access, params: resolved });
  } catch (error) {
    return signingErrorResponse(error, `mobile ${tag}`);
  }
}
