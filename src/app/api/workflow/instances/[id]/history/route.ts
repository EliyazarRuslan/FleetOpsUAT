import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { rolesOf } from '@/types/auth';
import { getHistory } from '@/server/workflow';
import { getInstanceById } from '@/server/workflow/repository';

/** GET /api/workflow/instances/[id]/history — full action history (oldest first). */
export async function GET(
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

    const instance = await getInstanceById(instanceId);
    if (!instance) {
      return NextResponse.json({ success: false, error: 'Workflow instance not found' }, { status: 404 });
    }

    const roles = rolesOf(user);
    const authorized =
      user.userId === instance.initiatedBy ||
      user.userId === instance.assignedUserId ||
      roles.includes('super_admin') ||
      roles.includes('branch_manager');
    if (!authorized) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const data = await getHistory(instanceId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Failed to load workflow history:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load workflow history' },
      { status: 500 },
    );
  }
}
