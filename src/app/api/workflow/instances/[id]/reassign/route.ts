import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { reassign } from '@/server/workflow';

/** Map an engine error string to the appropriate HTTP status. */
function statusForEngineError(error: string | undefined): number {
  const msg = (error ?? '').toLowerCase();
  if (msg.includes('assigned to another')) return 403;
  if (msg.includes('not pending') || msg.includes('already')) return 409;
  return 400;
}

/** POST /api/workflow/instances/[id]/reassign — pin an instance to another user. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireRole(request, ['super_admin', 'branch_manager']);

    const { id } = await params;
    const instanceId = parseInt(id, 10);
    if (isNaN(instanceId)) {
      return NextResponse.json({ success: false, error: 'Invalid instance ID' }, { status: 400 });
    }

    let toUserId: number | undefined;
    let comment: string | undefined;
    try {
      const body = (await request.json()) as { toUserId?: unknown; comment?: unknown };
      if (typeof body?.toUserId === 'number') toUserId = body.toUserId;
      if (typeof body?.comment === 'string') comment = body.comment;
    } catch {
      // Invalid JSON — handled by the missing-toUserId check below.
    }

    if (typeof toUserId !== 'number' || !Number.isInteger(toUserId)) {
      return NextResponse.json(
        { success: false, error: 'A valid toUserId is required' },
        { status: 400 },
      );
    }

    const result = await reassign({
      instanceId,
      toUserId,
      actorUserId: user.userId,
      comment,
    });

    if (result.success) {
      return NextResponse.json(result, { status: 200 });
    }
    return NextResponse.json(result, { status: statusForEngineError(result.error) });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('Failed to reassign workflow instance:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to reassign workflow instance' },
      { status: 500 },
    );
  }
}
