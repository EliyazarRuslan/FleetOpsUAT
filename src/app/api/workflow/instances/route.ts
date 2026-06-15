import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { rolesOf } from '@/types/auth';
import { getInstanceForObject } from '@/server/workflow';
import type { WorkflowObjectType } from '@/server/workflow';

const VALID_OBJECT_TYPES: readonly WorkflowObjectType[] = [
  'QUOTATION',
  'DETAILING_REOPEN',
  'USER_REGISTRATION',
];

/** GET /api/workflow/instances?objectType=&objectId= — the open instance for an object. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const APPROVER_ROLES: readonly string[] = [
      'super_admin',
      'branch_manager',
      'cce',
      'customer_service',
    ];
    if (!rolesOf(user).some((role) => APPROVER_ROLES.includes(role))) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const objectType = request.nextUrl.searchParams.get('objectType');
    const objectId = request.nextUrl.searchParams.get('objectId');

    if (!objectType || !objectId) {
      return NextResponse.json(
        { success: false, error: 'objectType and objectId are required' },
        { status: 400 },
      );
    }
    if (!VALID_OBJECT_TYPES.includes(objectType as WorkflowObjectType)) {
      return NextResponse.json({ success: false, error: 'Invalid objectType' }, { status: 400 });
    }

    const data = await getInstanceForObject(objectType as WorkflowObjectType, objectId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Failed to load workflow instance:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load workflow instance' },
      { status: 500 },
    );
  }
}
