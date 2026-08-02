import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { rolesOf } from '@/types/auth';
import { listPendingForUser } from '@/server/workflow';
import { resolveObjectLabels, labelKey } from '@/server/workflow/objectLabels';

/** GET /api/workflow/my-approvals — pending approval inbox for the current user. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const data = await listPendingForUser(user.userId, rolesOf(user));

    // The engine only stores objectType + objectId, so decorate each item with
    // what the object actually is (vehicle, job number, who asked for it) —
    // an approver cannot judge a raw cuid.
    const labels = await resolveObjectLabels(data);
    const decorated = data.map((item) => {
      const label = labels.get(labelKey(item.objectType, item.objectId));
      return label ? { ...item, ...label } : item;
    });

    return NextResponse.json({ success: true, data: decorated });
  } catch (error) {
    console.error('Failed to list pending approvals:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to list pending approvals' },
      { status: 500 },
    );
  }
}
