import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AuthError, getUserFromRequest } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { MASTER_RATE_DOCUMENT_MAX_BYTES, MASTER_RATE_DOCUMENT_TYPES, type AccountMasterRateDocument } from '@/lib/limousineAccountRates';
import { jobCodeOf, tripLinesOf } from '@/lib/limousineTrip';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { isMissingTable } from '@/server/limousineOptions';
import { putStorageFile } from '@/server/sharepoint/store';

/**
 * Files attached to a limousine job (booking form, PO, itinerary).
 *
 *   GET    /api/bookings/[id]/documents                — list
 *   POST   /api/bookings/[id]/documents                — multipart upload (`file`)
 *   DELETE /api/bookings/[id]/documents?documentId=…   — detach (bytes are kept)
 *
 * Bytes go to file storage under `limousine-jobs/<bookingId>/`; served back
 * through /api/files/[...path]. Same types and 15MB cap as contract documents.
 */

const CATEGORY = 'limousine-jobs';
/** Same writers as editing the job (/api/bookings/[id]). */
const BOOKING_ROLES = ['super_admin', 'branch_manager', 'cce', 'customer_service'] as const;
const MISSING_TABLE = 'Job attachments are not set up yet — run scripts/add-limousine-job-documents-table.ts';
const idSchema = z.string().uuid();

type DocumentRow = { id: string; storage_path: string; original_name: string; mime_type: string; size_bytes: number; created_at: Date | string };
type RouteContext = { params: Promise<{ id: string }> };

function toWire(row: DocumentRow): AccountMasterRateDocument {
  return {
    id: row.id,
    originalName: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    url: `/api/files/${row.storage_path}`,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

function fail(error: unknown, action: 'load' | 'upload' | 'remove') {
  if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE }, { status: 503 });
  console.error(`[booking documents] ${action} failed:`, error);
  return NextResponse.json({ success: false, error: `Failed to ${action} job attachments` }, { status: 500 });
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    const pool = await getReadPool();
    const result = await pool.request().input('id', sql.UniqueIdentifier, id).query<DocumentRow>(`
      SELECT id, storage_path, original_name, mime_type, size_bytes, created_at
      FROM dbo.fc_limousine_job_documents WHERE booking_id = @id ORDER BY created_at DESC
    `);
    return NextResponse.json({ success: true, data: result.recordset.map(toWire) });
  } catch (error) {
    return fail(error, 'load');
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'edit', { legacyRoles: [...BOOKING_ROLES] });
    const { id } = await params;
    if (!idSchema.safeParse(id).success) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    const formData = await request.formData().catch(() => null);
    const file = formData?.get('file');
    if (!(file instanceof File)) return NextResponse.json({ success: false, error: 'No file provided' }, { status: 400 });
    const ext = MASTER_RATE_DOCUMENT_TYPES[file.type];
    if (!ext) return NextResponse.json({ success: false, error: `File type ${file.type || 'unknown'} not allowed. Use PDF, image, Word or Excel.` }, { status: 400 });
    if (file.size === 0) return NextResponse.json({ success: false, error: 'File is empty' }, { status: 400 });
    if (file.size > MASTER_RATE_DOCUMENT_MAX_BYTES) return NextResponse.json({ success: false, error: 'File too large. Maximum 15MB.' }, { status: 400 });

    const pool = await getPool();
    const job = await pool.request().input('id', sql.UniqueIdentifier, id).query<{ notes: string | null }>('SELECT notes FROM bookings WHERE id = @id');
    const row = job.recordset[0];
    if (!row) return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    if (!tripLinesOf(row.notes).length) return NextResponse.json({ success: false, error: 'Attachments apply to limousine jobs only' }, { status: 400 });

    const documentId = randomUUID();
    const storagePath = `${CATEGORY}/${id}/${documentId}.${ext}`;
    await putStorageFile({ buffer: Buffer.from(await file.arrayBuffer()), mimeType: file.type, category: CATEGORY, subPath: storagePath });
    const originalName = file.name.slice(0, 400) || `attachment.${ext}`;
    const inserted = await pool.request()
      .input('id', sql.UniqueIdentifier, documentId)
      .input('booking_id', sql.UniqueIdentifier, id)
      .input('storage_path', sql.NVarChar(400), storagePath)
      .input('original_name', sql.NVarChar(400), originalName)
      .input('mime_type', sql.NVarChar(100), file.type)
      .input('size_bytes', sql.Int, file.size)
      .input('uploaded_by', sql.Int, user.userId)
      .query<DocumentRow>(`
        INSERT INTO dbo.fc_limousine_job_documents (id, booking_id, storage_path, original_name, mime_type, size_bytes, uploaded_by)
        OUTPUT INSERTED.id, INSERTED.storage_path, INSERTED.original_name, INSERTED.mime_type, INSERTED.size_bytes, INSERTED.created_at
        VALUES (@id, @booking_id, @storage_path, @original_name, @mime_type, @size_bytes, @uploaded_by)
      `);

    const code = jobCodeOf(row.notes);
    logActionAudit(user, {
      action: 'CREATE', module: 'bookings', recordTable: 'fc_limousine_job_documents', recordId: documentId,
      summary: `Attached ${originalName} to limousine job ${code ? `#${code}` : id}`,
    }).catch((error) => console.error('[booking documents POST] audit failed:', error));
    return NextResponse.json({ success: true, data: toWire(inserted.recordset[0]) }, { status: 201 });
  } catch (error) {
    return fail(error, 'upload');
  }
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleAction(request, 'bookings', 'edit', { legacyRoles: [...BOOKING_ROLES] });
    const { id } = await params;
    const documentId = request.nextUrl.searchParams.get('documentId') ?? '';
    if (!idSchema.safeParse(id).success || !idSchema.safeParse(documentId).success) {
      return NextResponse.json({ success: false, error: 'Attachment not found' }, { status: 404 });
    }
    const pool = await getPool();
    const deleted = await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('document_id', sql.UniqueIdentifier, documentId)
      .query<{ original_name: string }>(`
        DELETE FROM dbo.fc_limousine_job_documents OUTPUT DELETED.original_name
        WHERE id = @document_id AND booking_id = @id
      `);
    const removed = deleted.recordset[0];
    if (!removed) return NextResponse.json({ success: false, error: 'Attachment not found' }, { status: 404 });
    logActionAudit(user, {
      action: 'DELETE', module: 'bookings', recordTable: 'fc_limousine_job_documents', recordId: documentId,
      summary: `Removed ${removed.original_name} from limousine job ${id}`,
    }).catch((error) => console.error('[booking documents DELETE] audit failed:', error));
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error, 'remove');
  }
}
