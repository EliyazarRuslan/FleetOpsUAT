import { db } from '@/server/db';
import { getReadPool, sql } from '@/lib/db';

/**
 * Mirror a web-side assignment into fc_mobile_dispatches so the job appears
 * in the assignee's mobile Jobs queue (and unlocks the prefilled form).
 *
 * Same contract as the dispatch mirror in /api/runner/link: resolve the web
 * user's email, lazily create the mobile account when it doesn't exist yet
 * (SSO sentinel — matches /api/mobile/auth/from-web), then upsert the
 * dispatch row. Also stamps breakdown_cases.assigned_to for BREAKDOWN cases.
 *
 * Best-effort by design: callers must never fail the parent create/assign
 * when the assignee has no resolvable mobile identity.
 */
export async function mirrorDispatchToMobile(args: {
  caseType: 'BREAKDOWN' | 'DETAILING' | 'ACCIDENT';
  caseId: string;
  webUserId: number;
  dispatchedByUserId: number;
}): Promise<void> {
  const { caseType, caseId, webUserId, dispatchedByUserId } = args;

  const pool = await getReadPool();
  const webUserRes = await pool
    .request()
    .input('uid', sql.Int, webUserId)
    .query<{ email: string | null; full_name: string | null }>(
      'SELECT email, full_name FROM users WHERE id = @uid',
    );
  const email = webUserRes.recordset[0]?.email?.trim().toLowerCase();
  const fullName = webUserRes.recordset[0]?.full_name?.trim() || null;
  if (!email || !email.includes('@')) return;

  const mobileUser = await db.mobileUser.upsert({
    where: { email },
    // Keep the mobile display name in step with the web full name when
    // known (never clobber with a null).
    update: fullName ? { fullName } : {},
    create: {
      email,
      fullName: fullName || email.split('@')[0],
      passwordHash: 'sso:azure-ad',
      role: 'FIELD_OFFICER',
      active: true,
    },
  });

  await db.mobileDispatch.upsert({
    where: { caseType_caseId_mobileUserId: { caseType, caseId, mobileUserId: mobileUser.id } },
    update: { status: 'DISPATCHED', cancelledAt: null },
    create: {
      caseType,
      caseId,
      mobileUserId: mobileUser.id,
      dispatchedBy: dispatchedByUserId,
      status: 'DISPATCHED',
    },
  });

  if (caseType === 'BREAKDOWN') {
    await db.breakdownCase.update({
      where: { id: caseId },
      data: { assignedTo: webUserId },
    });
  }
}
