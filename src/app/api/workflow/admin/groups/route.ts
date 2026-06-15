import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { listGroupsWithCounts } from '@/server/workflow/repository';
import type { ApiResponse, WorkflowGroup } from '@/server/workflow';

/**
 * Workflow groups (Settings → Workflow).
 *
 * GET — list groups with their member counts. super_admin only.
 */

type GroupWithCount = WorkflowGroup & { memberCount: number };

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);
    const groups = await listGroupsWithCounts();
    const body: ApiResponse<GroupWithCount[]> = { success: true, data: groups };
    return NextResponse.json(body);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/groups GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load groups' }, { status: 500 });
  }
}
