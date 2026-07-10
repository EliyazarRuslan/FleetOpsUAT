/**
 * POST /api/fleet/upload/commit
 *
 * Multipart { file, mapping }. `mapping` is a JSON string of
 * Record<header, targetKey>. Re-parses the workbook and UPSERTS each mapped row
 * into fc_fleet_listing (keyed by vehicle_no), then best-effort syncs shared
 * fields to the vehicles master. NEVER deletes. Stateless — the client re-sends
 * the file plus the confirmed mapping.
 *
 * Auth: super_admin only (matches the fleet-listing import route).
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { commitUpload } from '@/server/imports/fleetUploadImport';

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
    const user = await requireRole(request, ['super_admin']);

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const mappingRaw = formData.get('mapping');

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
    if (typeof mappingRaw !== 'string' || mappingRaw.trim() === '') {
      return NextResponse.json({ success: false, error: 'Mapping is required' }, { status: 400 });
    }

    let mapping: Record<string, string | null | undefined>;
    try {
      const parsed = JSON.parse(mappingRaw);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('not an object');
      }
      mapping = parsed as Record<string, string | null | undefined>;
    } catch {
      return NextResponse.json({ success: false, error: 'Invalid mapping JSON' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await commitUpload(buffer, mapping, user.userId);

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[fleet-upload-commit] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to commit upload' }, { status: 500 });
  }
}
