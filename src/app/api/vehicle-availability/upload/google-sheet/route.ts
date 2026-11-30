/**
 * POST /api/vehicle-availability/upload/google-sheet
 *
 * Downloads the Vehicle availability workbook from the Google Sheet configured on this
 * server and returns it as .xlsx. The Data Load screen sends it through the
 * same preview and commit as an uploaded file — nothing is written here.
 *
 * Auth: super_admin only (matches the Vehicle availability upload routes).
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { sheetPullResponse } from '@/server/imports/sheetPullResponse';

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);
    return await sheetPullResponse('vehicle-availability', user.userId);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vehicle-availability-sheet-pull] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to pull the Google Sheet' }, { status: 500 });
  }
}
