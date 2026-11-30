/**
 * POST /api/fleet/upload/google-sheet
 *
 * Downloads the fleet listing tab of the Google Sheet configured on this
 * server (FLEET_SHEET_URL, read as the service account in
 * GOOGLE_SHEETS_KEY_FILE) and returns it as an .xlsx workbook. The Data Load
 * screen then sends that workbook through the same preview and commit as an
 * uploaded file — nothing is written here.
 *
 * Auth: super_admin only (matches the fleet upload routes).
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { sheetPullResponse } from '@/server/imports/sheetPullResponse';

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);
    return await sheetPullResponse('fleet', user.userId);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[fleet-sheet-pull] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to pull the Google Sheet' }, { status: 500 });
  }
}
