import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { rolesOf } from '@/types/auth';
import { approve } from '@/server/workflow';
import { afterWorkflowDecided } from '@/server/vendorPortal/notify';

/** Map an engine error string to the appropriate HTTP status. */
function statusForEngineError(error: string | undefined): number {
  const msg = (error ?? '').toLowerCase();
  if (msg.includes('assigned to another')) return 403;
  if (msg.includes('not pending') || msg.includes('already')) return 409;
  return 400;
}

/** POST /api/workflow/instances/[id]/approve — approve a pending instance. */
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

    let comment: string | undefined;
    try {
      const body = (await request.json()) as { comment?: unknown };
      if (typeof body?.comment === 'string') comment = body.comment;
    } catch {
      // No/invalid JSON body — comment is optional, proceed without it.
    }

    const result = await approve({
      instanceId,
      userId: user.userId,
      roles: rolesOf(user),
      comment,
    });

    if (result.success) {
      afterWorkflowDecided(result.data)
        .catch((e) => console.error('[workflow approve] vendor notify failed:', e));
      return NextResponse.json(result, { status: 200 });
    }
    return NextResponse.json(result, { status: statusForEngineError(result.error) });
  } catch (error) {
    console.error('Failed to approve workflow instance:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to approve workflow instance' },
      { status: 500 },
    );
  }
}
