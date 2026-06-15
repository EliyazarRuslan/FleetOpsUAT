import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, AuthError } from '@/lib/auth';
import {
  getGroupById,
  listGroupMembers,
  addGroupMember,
  removeGroupMember,
} from '@/server/workflow/repository';
import type { ApiResponse } from '@/server/workflow';

/**
 * Members of a workflow group (Settings → Workflow).
 *
 * GET    — list members (with display name + email).
 * POST   — add a member ({ userId }).
 * DELETE — remove a member (?userId=).
 *
 * super_admin only.
 */

type GroupMember = { userId: number; name: string; email: string };

const addSchema = z.object({ userId: z.number().int().positive() });

async function resolveGroupId(params: Promise<{ id: string }>): Promise<number | null> {
  const { id } = await params;
  const groupId = parseInt(id, 10);
  return Number.isFinite(groupId) ? groupId : null;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const groupId = await resolveGroupId(params);
    if (groupId === null) {
      return NextResponse.json({ success: false, error: 'Invalid group id' }, { status: 400 });
    }

    const group = await getGroupById(groupId);
    if (!group) {
      return NextResponse.json({ success: false, error: 'Group not found' }, { status: 404 });
    }

    const members = await listGroupMembers(groupId);
    const body: ApiResponse<GroupMember[]> = { success: true, data: members };
    return NextResponse.json(body);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/groups/[id]/members GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load members' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const groupId = await resolveGroupId(params);
    if (groupId === null) {
      return NextResponse.json({ success: false, error: 'Invalid group id' }, { status: 400 });
    }

    const json = await request.json().catch(() => null);
    const parsed = addSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid request' }, { status: 400 });
    }

    const group = await getGroupById(groupId);
    if (!group) {
      return NextResponse.json({ success: false, error: 'Group not found' }, { status: 404 });
    }

    await addGroupMember(groupId, parsed.data.userId);
    return NextResponse.json({ success: true }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/groups/[id]/members POST]', error);
    return NextResponse.json({ success: false, error: 'Failed to add member' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(request, ['super_admin']);

    const groupId = await resolveGroupId(params);
    if (groupId === null) {
      return NextResponse.json({ success: false, error: 'Invalid group id' }, { status: 400 });
    }

    const userId = parseInt(new URL(request.url).searchParams.get('userId') ?? '', 10);
    if (!Number.isFinite(userId)) {
      return NextResponse.json({ success: false, error: 'userId required' }, { status: 400 });
    }

    const group = await getGroupById(groupId);
    if (!group) {
      return NextResponse.json({ success: false, error: 'Group not found' }, { status: 404 });
    }

    const removed = await removeGroupMember(groupId, userId);
    if (!removed) {
      return NextResponse.json({ success: false, error: 'Member not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workflow/admin/groups/[id]/members DELETE]', error);
    return NextResponse.json({ success: false, error: 'Failed to remove member' }, { status: 500 });
  }
}
