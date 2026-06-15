import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { resolveWebUserId } from '@/lib/mobile/resolveWebUserId';
import { getReadPool, sql } from '@/lib/db';
import { listPendingForUser } from '@/server/workflow';
import { parseRolesCsv, type Role } from '@/types/auth';
import type { ApiResponse, PendingItem } from '@/server/workflow';

/**
 * GET /api/mobile/workflow/my-approvals
 *
 * Approval inbox for the authenticated mobile user. The mobile JWT only carries
 * email/fullName (no numeric id), so we map email → web `users.id` via the
 * shared resolveWebUserId helper, then read the user's roles (single `role` +
 * CSV `roles`) to drive PERSON/ROLE/GROUP assignment resolution in the engine.
 *
 * Auth: mobile bearer JWT.
 */
export async function GET(
  request: NextRequest,
): Promise<NextResponse<ApiResponse<PendingItem[]>>> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    const userId = await resolveWebUserId(mobileUser.email);
    if (userId === null) {
      return NextResponse.json(
        { success: false, error: 'No matching web user' },
        { status: 404 },
      );
    }

    const roles = await getRolesForUserId(userId);

    const items = await listPendingForUser(userId, roles);
    return NextResponse.json({ success: true, data: items });
  } catch (error) {
    console.error('[mobile my-approvals] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load approvals' },
      { status: 500 },
    );
  }
}

/** Read a web user's roles (single `role` + CSV `roles`) as a clean Role[]. */
async function getRolesForUserId(userId: number): Promise<Role[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('id', sql.Int, userId)
    .query<{ role: string | null; roles: string | null }>(
      `SELECT TOP 1 role, roles FROM users WHERE id = @id`,
    );
  const row = result.recordset[0];
  if (!row) return [];
  return parseRolesCsv(row.roles, (row.role ?? '') as Role);
}
