/**
 * POST /api/vehicle-availability/upload/commit
 *
 * Multipart { file }. Re-parses the Vehicle Availability workbook and performs
 * a FULL REPLACE per source_tab (AVAILABLE / LOUST / LONG_TERM): existing rows
 * in each tab are deleted, then every parsed row is inserted.
 *
 * Auth: super_admin only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { commitVehicleAvailabilityUpload } from '@/server/imports/vehicleAvailabilityUploadImport';

const MAX_SIZE = 25 * 1024 * 1024; // 25MB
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
    const result = await commitVehicleAvailabilityUpload(buffer);

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vehicle-availability-upload-commit] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to commit upload' }, { status: 500 });
  }
}
