import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { MASTER_RATE_DOCUMENT_MAX_BYTES, MASTER_RATE_DOCUMENT_TYPES } from '@/lib/limousineAccountRates';
import { requireModuleAction } from '@/server/accessControl';
import { LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { logActionAudit } from '@/server/audit';
import { putStorageFile } from '@/server/sharepoint/store';
import {
  MASTER_RATE_DOCUMENT_CATEGORY,
  masterRateDocumentsFail,
  toMasterRateDocumentWire,
  type MasterRateDocumentRow,
} from '@/server/limousineAccountMasterRateDocuments';

/**
 * Files attached to one account master-rate period (signed contract, rate card).
 *
 *   GET  …/master-rates/[periodId]/documents — list
 *   POST …/master-rates/[periodId]/documents — multipart upload (`file`)
 *
 * Bytes go to file storage under `limousine-contracts/<periodId>/`; the row keeps
 * metadata and the storage sub-path. Served back through /api/files/[...path].
 */

type RouteContext = { params: Promise<{ accountId: string; periodId: string }> };
const idSchema = z.string().uuid();

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const { accountId, periodId } = await params;
    if (!idSchema.safeParse(accountId).success || !idSchema.safeParse(periodId).success) {
      return NextResponse.json({ success: false, error: 'Invalid account or period id' }, { status: 400 });
    }
    const pool = await getReadPool();
    const result = await pool.request()
      .input('account_id', sql.UniqueIdentifier, accountId)
      .input('period_id', sql.UniqueIdentifier, periodId)
      .query<MasterRateDocumentRow>(`
        SELECT d.id, d.storage_path, d.original_name, d.mime_type, d.size_bytes, d.created_at
        FROM dbo.fc_limousine_account_master_rate_documents d
        JOIN dbo.fc_limousine_account_master_rates p ON p.id = d.period_id
        WHERE d.period_id = @period_id AND p.account_id = @account_id
        ORDER BY d.created_at DESC
      `);
    return NextResponse.json({ success: true, data: result.recordset.map(toMasterRateDocumentWire) });
  } catch (error) {
    return masterRateDocumentsFail(error, 'load');
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const { accountId, periodId } = await params;
    if (!idSchema.safeParse(accountId).success || !idSchema.safeParse(periodId).success) {
      return NextResponse.json({ success: false, error: 'Invalid account or period id' }, { status: 400 });
    }
    const formData = await request.formData().catch(() => null);
    const file = formData?.get('file');
    if (!(file instanceof File)) return NextResponse.json({ success: false, error: 'No file provided' }, { status: 400 });
    const ext = MASTER_RATE_DOCUMENT_TYPES[file.type];
    if (!ext) {
      return NextResponse.json({ success: false, error: `File type ${file.type || 'unknown'} not allowed. Use PDF, image, Word or Excel.` }, { status: 400 });
    }
    if (file.size === 0) return NextResponse.json({ success: false, error: 'File is empty' }, { status: 400 });
    if (file.size > MASTER_RATE_DOCUMENT_MAX_BYTES) {
      return NextResponse.json({ success: false, error: 'File too large. Maximum 15MB.' }, { status: 400 });
    }

    const pool = await getPool();
    const period = await pool.request()
      .input('account_id', sql.UniqueIdentifier, accountId)
      .input('period_id', sql.UniqueIdentifier, periodId)
      .query<{ id: string }>('SELECT id FROM dbo.fc_limousine_account_master_rates WHERE id = @period_id AND account_id = @account_id');
    if (!period.recordset[0]) return NextResponse.json({ success: false, error: 'Master contract period not found' }, { status: 404 });

    const id = randomUUID();
    const storagePath = `${MASTER_RATE_DOCUMENT_CATEGORY}/${periodId}/${id}.${ext}`;
    await putStorageFile({
      buffer: Buffer.from(await file.arrayBuffer()),
      mimeType: file.type,
      category: MASTER_RATE_DOCUMENT_CATEGORY,
      subPath: storagePath,
    });
    const originalName = file.name.slice(0, 400) || `contract.${ext}`;
    const inserted = await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('period_id', sql.UniqueIdentifier, periodId)
      .input('storage_path', sql.NVarChar(400), storagePath)
      .input('original_name', sql.NVarChar(400), originalName)
      .input('mime_type', sql.NVarChar(100), file.type)
      .input('size_bytes', sql.Int, file.size)
      .input('uploaded_by', sql.Int, user.userId)
      .query<MasterRateDocumentRow>(`
        INSERT INTO dbo.fc_limousine_account_master_rate_documents
          (id, period_id, storage_path, original_name, mime_type, size_bytes, uploaded_by)
        OUTPUT INSERTED.id, INSERTED.storage_path, INSERTED.original_name, INSERTED.mime_type, INSERTED.size_bytes, INSERTED.created_at
        VALUES (@id, @period_id, @storage_path, @original_name, @mime_type, @size_bytes, @uploaded_by)
      `);

    logActionAudit(user, {
      action: 'CREATE', module: 'limousine', recordTable: 'fc_limousine_account_master_rate_documents', recordId: id,
      summary: `Attached ${originalName} to Master contract period ${periodId} (account ${accountId})`,
    }).catch((error) => console.error('[limousine account master rate documents POST] audit failed:', error));
    return NextResponse.json({ success: true, data: toMasterRateDocumentWire(inserted.recordset[0]) }, { status: 201 });
  } catch (error) {
    return masterRateDocumentsFail(error, 'upload');
  }
}
