import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { resolveWebUserId } from '@/lib/mobile/resolveWebUserId';
import { getReadPool, sql } from '@/lib/db';
import { reject } from '@/server/workflow';
import { afterWorkflowDecided } from '@/server/vendorPortal/notify';
import { parseRolesCsv, type Role } from '@/types/auth';
import type { ApiResponse, WorkflowInstance } from '@/server/workflow';

/**
 * POST /api/mobile/workflow/instances/[id]/reject
 *
 * Reject the current step of a workflow instance from the mobile inbox.
 * Body: { reason: string } — a non-empty reason is required (400 otherwise).
 * The reason is recorded as the action comment.
 *
 * The mobile JWT carries no numeric id, so email → web `users.id` is resolved
 * via the shared resolveWebUserId helper, and the user's roles drive the
 * engine's actor-permission check.
 *
 * Auth: mobile bearer JWT.
 */

const bodySchema = z.object({
  reason: z.string().trim().min(1, 'Reason is required').max(1000),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse<ApiResponse<WorkflowInstance>>> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    const { id } = await params;
    const instanceId = Number(id);
    if (!Number.isInteger(instanceId) || instanceId <= 0) {
      return NextResponse.json(
        { success: false, error: 'Invalid instance id' },
        { status: 400 },
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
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

    const result = await reject({
      instanceId,
      userId,
      roles,
      comment: parsed.data.reason,
    });

    if (result.success) {
      afterWorkflowDecided(result.data, parsed.data.reason)
        .catch((e) => console.error('[mobile workflow reject] vendor notify failed:', e));
      return NextResponse.json(result, { status: 200 });
    }
    return NextResponse.json(result, { status: statusForEngineError(result.error) });
  } catch (error) {
    console.error('[mobile workflow reject] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to reject item' },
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

/**
 * Map an engine failure message to an HTTP status:
 *  - "assigned to another approver" → 403 (actor lacks permission on this step)
 *  - "not found"                    → 404
 *  - "already <status>" / not pending → 409 (state conflict)
 *  - anything else                  → 400
 */
function statusForEngineError(error: string | undefined): number {
  const msg = (error ?? '').toLowerCase();
  if (msg.includes('assigned to another')) return 403;
  if (msg.includes('not found')) return 404;
  if (msg.includes('already') || msg.includes('not pending')) return 409;
  return 400;
}
