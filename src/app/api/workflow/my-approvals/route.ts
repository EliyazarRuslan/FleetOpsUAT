import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { rolesOf } from '@/types/auth';
import { listPendingForUser } from '@/server/workflow';

/** GET /api/workflow/my-approvals — pending approval inbox for the current user. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const data = await listPendingForUser(user.userId, rolesOf(user));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Failed to list pending approvals:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to list pending approvals' },
      { status: 500 },
    );
  }
}
