import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { listDecidedByUser } from '@/server/workflow/decidedQueries';
import { resolveObjectLabels, labelKey } from '@/server/workflow/objectLabels';

/**
 * GET /api/workflow/my-approvals/decided — the approvals the current user has
 * already approved or rejected (newest first). Same access as the pending
 * inbox: any signed-in user, and only their own decisions.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const data = await listDecidedByUser(user.userId);
    const labels = await resolveObjectLabels(data);
    const decorated = data.map((item) => {
      const label = labels.get(labelKey(item.objectType, item.objectId));
      return label ? { ...item, ...label } : item;
    });

    return NextResponse.json({ success: true, data: decorated });
  } catch (error) {
    console.error('Failed to list decided approvals:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to list decided approvals' },
      { status: 500 },
    );
  }
}
