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
import { pullConfiguredFleetSheet, SheetPullError, type SheetPullCode } from '@/server/imports/googleSheet';

const STATUS: Record<SheetPullCode, number> = {
  NOT_CONFIGURED: 503,
  KEY_UNREADABLE: 503,
  KEY_REJECTED: 502,
  NO_ACCESS: 502,
  NOT_A_WORKBOOK: 502,
  TOO_LARGE: 413,
  UNREACHABLE: 502,
};

export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, ['super_admin']);
    const bytes = await pullConfiguredFleetSheet();
    // Nothing is written here; the commit that may follow is audited as an upload.
    console.info(`[fleet-sheet-pull] ${Math.round(bytes.byteLength / 1024)} KB pulled for preview by user ${user.userId}`);
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    if (error instanceof SheetPullError) {
      console.error(`[fleet-sheet-pull] ${error.code}: ${error.message}`);
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: STATUS[error.code] });
    }
    console.error('[fleet-sheet-pull] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to pull the Google Sheet' }, { status: 500 });
  }
}
