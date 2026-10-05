/**
 * GET /api/fleet/upload/template
 *
 * Returns a correctly-shaped .xlsx download whose single header row lists the
 * importable Fleet field labels. Users fill it in and upload via the preview /
 * commit routes.
 *
 * Auth: super_admin only (matches the fleet-listing import route).
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { buildTemplateBuffer } from '@/server/imports/fleetUploadImport';

export async function GET(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const buffer = await buildTemplateBuffer();
    const body = new Uint8Array(buffer);

    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="fleet_upload_template.xlsx"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[fleet-upload-template] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to build template' }, { status: 500 });
  }
}
