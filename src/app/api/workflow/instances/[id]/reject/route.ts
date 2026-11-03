import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { rolesOf } from '@/types/auth';
import { reject } from '@/server/workflow';
import { afterWorkflowDecided } from '@/server/vendorPortal/notify';

/** Map an engine error string to the appropriate HTTP status. */
function statusForEngineError(error: string | undefined): number {
  const msg = (error ?? '').toLowerCase();
  if (msg.includes('assigned to another')) return 403;
  if (msg.includes('not pending') || msg.includes('already')) return 409;
  return 400;
}

/** POST /api/workflow/instances/[id]/reject — reject a pending instance. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const { id } = await params;
    const instanceId = parseInt(id, 10);
    if (isNaN(instanceId)) {
      return NextResponse.json({ success: false, error: 'Invalid instance ID' }, { status: 400 });
    }

    let reason = '';
    try {
      const body = (await request.json()) as { reason?: unknown };
      if (typeof body?.reason === 'string') reason = body.reason.trim();
    } catch {
      // Invalid JSON — handled by the empty-reason check below.
    }

    if (!reason) {
      return NextResponse.json(
        { success: false, error: 'A rejection reason is required' },
        { status: 400 },
      );
    }

    const result = await reject({
      instanceId,
      userId: user.userId,
      roles: rolesOf(user),
      comment: reason,
    });

    if (result.success) {
      afterWorkflowDecided(result.data, reason)
        .catch((e) => console.error('[workflow reject] vendor notify failed:', e));
      return NextResponse.json(result, { status: 200 });
    }
    return NextResponse.json(result, { status: statusForEngineError(result.error) });
  } catch (error) {
    console.error('Failed to reject workflow instance:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to reject workflow instance' },
      { status: 500 },
    );
  }
}
