import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { setDelegate, clearDelegate } from '@/server/workflow';
// The public engine surface does not expose a delegate read; this is the
// documented data path for the current user's active delegate.
import { getActiveDelegateUserId } from '@/server/workflow/repository';

/** GET /api/workflow/delegates — the current user's active delegate (if any). */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const delegateUserId = await getActiveDelegateUserId(user.userId);
    return NextResponse.json({ success: true, data: { delegateUserId } });
  } catch (error) {
    console.error('Failed to load delegate:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load delegate' },
      { status: 500 },
    );
  }
}

/** POST /api/workflow/delegates — set the current user's delegate. */
export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    let delegateUserId: number | undefined;
    let fromDate: string | undefined;
    let toDate: string | undefined;
    try {
      const body = (await request.json()) as {
        delegateUserId?: unknown;
        fromDate?: unknown;
        toDate?: unknown;
      };
      if (typeof body?.delegateUserId === 'number') delegateUserId = body.delegateUserId;
      if (typeof body?.fromDate === 'string') fromDate = body.fromDate;
      if (typeof body?.toDate === 'string') toDate = body.toDate;
    } catch {
      // Invalid JSON — handled by the missing-delegateUserId check below.
    }

    if (typeof delegateUserId !== 'number' || !Number.isInteger(delegateUserId)) {
      return NextResponse.json(
        { success: false, error: 'A valid delegateUserId is required' },
        { status: 400 },
      );
    }

    const result = await setDelegate({
      userId: user.userId,
      delegateUserId,
      fromDate,
      toDate,
    });

    if (result.success) {
      return NextResponse.json(result, { status: 200 });
    }
    return NextResponse.json(result, { status: 400 });
  } catch (error) {
    console.error('Failed to set delegate:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to set delegate' },
      { status: 500 },
    );
  }
}

/** DELETE /api/workflow/delegates — clear the current user's delegate. */
export async function DELETE(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const result = await clearDelegate(user.userId);
    if (result.success) {
      return NextResponse.json(result, { status: 200 });
    }
    return NextResponse.json(result, { status: 400 });
  } catch (error) {
    console.error('Failed to clear delegate:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to clear delegate' },
      { status: 500 },
    );
  }
}
