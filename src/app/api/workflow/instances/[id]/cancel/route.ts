import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { rolesOf } from '@/types/auth';
import { cancel } from '@/server/workflow';

/** Map an engine error string to the appropriate HTTP status. */
function statusForEngineError(error: string | undefined): number {
  const msg = (error ?? '').toLowerCase();
  if (msg.includes('assigned to another')) return 403;
  if (msg.includes('not pending') || msg.includes('already')) return 409;
  return 400;
}

/** POST /api/workflow/instances/[id]/cancel — cancel an open instance. */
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

    let comment: string | undefined;
    try {
      const body = (await request.json()) as { comment?: unknown };
      if (typeof body?.comment === 'string') comment = body.comment;
    } catch {
      // No/invalid JSON body — comment is optional, proceed without it.
    }

    const result = await cancel({
      instanceId,
      userId: user.userId,
      roles: rolesOf(user),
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
    console.error('Failed to cancel workflow instance:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to cancel workflow instance' },
      { status: 500 },
    );
  }
}
