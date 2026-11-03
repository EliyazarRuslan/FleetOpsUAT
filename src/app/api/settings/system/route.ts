import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { poolInfo } from './poolInfo';

/**
 * Non-sensitive runtime/database facts for Settings → System Info.
 *
 * super_admin only. Returns only database name + encrypt flag per pool —
 * never the DB host/IP, the DB username, or any password.
 */
export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);
    return NextResponse.json({
      success: true,
      data: {
        read: poolInfo('PLATFORM'),
        write: poolInfo('DB'),
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[settings/system GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load system info' }, { status: 500 });
  }
}
