/**
 * POST /api/vehicle-availability/upload/preview
 *
 * Multipart { file }. Parses the Vehicle Availability ops workbook (3 fixed
 * sheets → 3 source_tab buckets) and returns per-tab counts + a sample so the
 * user can confirm before committing. Stateless — no file is persisted.
 *
 * Auth: super_admin only (matches the fleet upload routes).
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { previewVehicleAvailabilityUpload } from '@/server/imports/vehicleAvailabilityUploadImport';

const MAX_SIZE = 25 * 1024 * 1024; // 25MB — ops workbook exports run >10MB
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
    const data = await previewVehicleAvailabilityUpload(buffer);

    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vehicle-availability-upload-preview] failed:', error);
    const message = error instanceof Error && error.message.startsWith('Sheet ')
      ? error.message
      : 'Failed to preview upload';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
