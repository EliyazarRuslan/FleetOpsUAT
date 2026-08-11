import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';
import { putStorageFile } from '@/server/sharepoint/store';

/** Pre-v2 allowlist (was login-only): the export TYPE_ROLES for this module. */
const WRITE_ROLES = [
  'super_admin', 'branch_manager', 'rental_officer', 'inspector', 'workshop_staff',
] as const;

/**
 * LTA inspection documents (Module D — LTA document handling).
 *
 *   GET  /api/lta-inspections/[id]/documents  — list attached documents
 *   POST /api/lta-inspections/[id]/documents  — multipart upload (PDF or image)
 *
 * Files are written to the file-storage root under `lta-documents/<id>/` and
 * served back through /api/files/[...path]. The DB row holds metadata only.
 */

const MAX_SIZE = 15 * 1024 * 1024; // 15MB — inspection scans can be large
const ALLOWED_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
];
const DOC_TYPES = ['INSPECTION_CERT', 'ROAD_TAX', 'TEST_DRIVE', 'OTHER'];

const EXT_BY_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

interface DocRow {
  id: string;
  doc_type: string;
  filename: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  uploaded_by_user_id: number | null;
  created_at: Date;
}

function mapDoc(r: DocRow) {
  return {
    id: r.id,
    docType: r.doc_type,
    originalName: r.original_name,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    url: `/api/files/${r.filename}`,
    uploadedByUserId: r.uploaded_by_user_id,
    createdAt: r.created_at.toISOString(),
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { id } = await params;
    const pool = await getReadPool();
    const result = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query(`
        SELECT id, doc_type, filename, original_name, mime_type, size_bytes,
               uploaded_by_user_id, created_at
        FROM fc_lta_inspection_documents
        WHERE lta_inspection_id = @id
        ORDER BY created_at DESC
      `);
    return NextResponse.json({ success: true, data: result.recordset.map((r) => mapDoc(r as DocRow)) });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[lta documents GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load documents' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireModuleAction(request, 'lta-inspections', 'upload-document', {
      legacyRoles: [...WRITE_ROLES],
    });

    const { id } = await params;

    // Confirm the inspection exists before accepting an upload.
    const readPool = await getReadPool();
    const exists = await readPool.request()
      .input('id', sql.NVarChar(100), id)
      .query<{ id: string; vehicle_number: string | null }>(
        'SELECT TOP (1) id, vehicle_number FROM fc_lta_inspections WHERE id = @id',
      );
    if (exists.recordset.length === 0) {
      return NextResponse.json({ success: false, error: 'LTA inspection not found' }, { status: 404 });
    }
    const vehicleNumber = exists.recordset[0]?.vehicle_number ?? null;

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const rawDocType = (formData.get('docType') as string) || 'OTHER';
    const docType = DOC_TYPES.includes(rawDocType) ? rawDocType : 'OTHER';

    if (!file) {
      return NextResponse.json({ success: false, error: 'No file provided' }, { status: 400 });
    }
    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json(
        { success: false, error: `File type ${file.type || 'unknown'} not allowed. Use PDF, JPEG, PNG, or WebP.` },
        { status: 400 },
      );
    }
    if (file.size > MAX_SIZE) {
      return NextResponse.json({ success: false, error: 'File too large. Maximum 15MB.' }, { status: 400 });
    }

    const ext = EXT_BY_MIME[file.type] || 'bin';
    const docId = `ltadoc_${randomBytes(10).toString('hex')}`;
    const subPath = `lta-documents/${id}/${docId}.${ext}`;
    const buffer = Buffer.from(await file.arrayBuffer());
    await putStorageFile({
      buffer,
      mimeType: file.type,
      category: 'lta-documents',
      vehicleNumber,
      subPath,
    });

    const writePool = await getPool();
    await writePool.request()
      .input('id', sql.NVarChar(100), docId)
      .input('lta_id', sql.NVarChar(100), id)
      .input('doc_type', sql.NVarChar(50), docType)
      .input('filename', sql.NVarChar(400), subPath)
      .input('original_name', sql.NVarChar(400), file.name.slice(0, 400))
      .input('mime_type', sql.NVarChar(100), file.type)
      .input('size_bytes', sql.Int, file.size)
      .input('uploaded_by', sql.Int, user.userId)
      .query(`
        INSERT INTO fc_lta_inspection_documents
          (id, lta_inspection_id, doc_type, filename, original_name, mime_type, size_bytes, uploaded_by_user_id)
        VALUES
          (@id, @lta_id, @doc_type, @filename, @original_name, @mime_type, @size_bytes, @uploaded_by)
      `);

    return NextResponse.json(
      {
        success: true,
        data: {
          id: docId,
          docType,
          originalName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          url: `/api/files/${subPath}`,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[lta documents POST]', error);
    return NextResponse.json({ success: false, error: 'Upload failed' }, { status: 500 });
  }
}
