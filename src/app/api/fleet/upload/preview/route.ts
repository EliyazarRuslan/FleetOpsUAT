/**
 * POST /api/fleet/upload/preview
 *
 * Multipart { file }. Parses the uploaded .xlsx, returns a suggested header→
 * field mapping plus a sample + new/update counts so the user can confirm the
 * mapping before committing. Stateless — no file is persisted.
 *
 * Auth: super_admin only (matches the fleet-listing import route).
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { previewUpload } from '@/server/imports/fleetUploadImport';

const MAX_SIZE = 25 * 1024 * 1024; // 25MB — CCE workbook exports run ~13MB
const XLSX_EXT = /\.(xlsx|xls)$/i;
const XLSX_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/octet-stream',
  '',
]);

export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ success: false, error: 'No file provided' }, { status: 400 });
    }
    if (!XLSX_EXT.test(file.name) && !XLSX_TYPES.has(file.type)) {
      return NextResponse.json(
        { success: false, error: 'File must be an Excel workbook (.xlsx or .xls)' },
        { status: 400 },
      );
    }
    if (file.size > MAX_SIZE) {
      return NextResponse.json({ success: false, error: 'File too large. Maximum 25MB.' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const data = await previewUpload(buffer);

    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[fleet-upload-preview] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to preview upload' }, { status: 500 });
  }
}
