import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { db } from '@/server/db';

/**
 * POST — destructive wipe of all workshop_jobs rows. super_admin only.
 * Intended for cleaning up duplicate data before resyncing from detailing.
 */
export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const result = await db.workshopJob.deleteMany({});

    return NextResponse.json({
      success: true,
      data: { deleted: result.count },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[workshop reset]', error);
    return NextResponse.json({ success: false, error: 'Reset failed' }, { status: 500 });
  }
}
