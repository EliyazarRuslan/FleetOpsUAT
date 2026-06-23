import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';

/**
 * Non-sensitive runtime/database facts for Settings → System Info.
 *
 * super_admin only. Returns server/user/database/encrypt for each pool.
 * Passwords are NEVER returned.
 */
function poolInfo(prefix: 'DB' | 'PLATFORM') {
  return {
    server: process.env[`${prefix}_SERVER`] || null,
    database: process.env[`${prefix}_DATABASE`] || process.env[`${prefix}_NAME`] || null,
    user: process.env[`${prefix}_USER`] || null,
    encrypt: !/^(0|false|no|off)$/i.test(process.env[`${prefix}_ENCRYPT`] ?? 'true'),
  };
}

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
