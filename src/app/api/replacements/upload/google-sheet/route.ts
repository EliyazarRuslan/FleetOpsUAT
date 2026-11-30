/**
 * POST /api/replacements/upload/google-sheet
 *
 * Downloads the Replacement pool workbook from the Google Sheet configured on this
 * server and returns it as .xlsx. The Data Load screen sends it through the
 * same preview and commit as an uploaded file — nothing is written here.
 *
 * Auth: super_admin only (matches the Replacement pool upload routes).
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { sheetPullResponse } from '@/server/imports/sheetPullResponse';

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);
    return await sheetPullResponse('replacement-pool', user.userId);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[replacement-pool-sheet-pull] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to pull the Google Sheet' }, { status: 500 });
  }
}
