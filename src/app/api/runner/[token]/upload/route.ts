import { NextRequest, NextResponse } from 'next/server';
import { getPool, sql } from '@/lib/db';
import {
  getPhotoStore,
  PHOTO_KINDS,
  ALLOWED_MIMES,
  MAX_PHOTO_BYTES,
  type PhotoKind,
} from '@/lib/photoStore';

import { sanitizeRunnerImage, signRunnerAttachment } from '@/server/runnerAttachments';

type TokenRow = {
  token: string;
  job_id: string;
  expires_at: Date | string | null;
  revoked_at: Date | string | null;
};

function isExpired(expiresAt: Date | string | null): boolean {
  if (!expiresAt) return false;
  const exp = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  return exp.getTime() <= Date.now();
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
): Promise<NextResponse> {
  try {
    const { token } = await params;

    const cookieName = `rt_${token}`;
    const cookieValue = request.cookies.get(cookieName)?.value;
    if (!cookieValue || cookieValue !== token) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized — verify PIN first' },
        { status: 401 },
      );
    }

    const contentType = request.headers.get('content-type') || '';
    if (!contentType.includes('multipart/form-data')) {
      return NextResponse.json(
        { success: false, error: 'Content-Type must be multipart/form-data' },
        { status: 400 },
      );
    }

    const form = await request.formData();
    const kindRaw = form.get('kind');
    const file = form.get('file');

    if (typeof kindRaw !== 'string' || !PHOTO_KINDS.includes(kindRaw as PhotoKind)) {
      return NextResponse.json(
        { success: false, error: `kind must be one of: ${PHOTO_KINDS.join(', ')}` },
        { status: 400 },
      );
    }
    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: 'file is required' },
        { status: 400 },
      );
    }
    if (!ALLOWED_MIMES.has(file.type)) {
      return NextResponse.json(
        { success: false, error: `Unsupported mime type: ${file.type}` },
        { status: 400 },
      );
    }
    if (file.size > MAX_PHOTO_BYTES) {
      return NextResponse.json(
        { success: false, error: `File exceeds ${MAX_PHOTO_BYTES} bytes` },
        { status: 413 },
      );
    }

    const pool = await getPool();
    const tokenResult = await pool
      .request()
      .input('token', sql.VarChar(100), token)
      .query<TokenRow>(`
        SELECT token, job_id, expires_at, revoked_at
        FROM fc_runner_tokens
        WHERE token = @token
      `);
    const row = tokenResult.recordset[0];
    if (!row) {
      return NextResponse.json({ success: false, error: 'Token not found' }, { status: 404 });
    }
    if (row.revoked_at) {
      return NextResponse.json({ success: false, error: 'Token revoked' }, { status: 403 });
    }
    if (isExpired(row.expires_at)) {
      return NextResponse.json({ success: false, error: 'Token expired' }, { status: 403 });
    }

    let vehicleNumber: string | null = null;
    try {
      const vr = await pool
        .request()
        .input('jobId', sql.NVarChar(100), row.job_id)
        .query<{ vehicle_number: string | null }>(`
          SELECT TOP 1 vehicle_number FROM fc_detailing_jobs WHERE id = @jobId
        `);
      vehicleNumber = vr.recordset[0]?.vehicle_number ?? null;
    } catch {
      // Best-effort — upload proceeds under _unlinked when SharePoint is on.
    }

    const arrayBuffer = await file.arrayBuffer();
    let buffer: Buffer;
    try { buffer = await sanitizeRunnerImage(Buffer.from(arrayBuffer)); }
    catch { return NextResponse.json({ success: false, error: 'Invalid image contents' }, { status: 400 }); }
    if (buffer.length > MAX_PHOTO_BYTES) return NextResponse.json({ success: false, error: 'Image too large' }, { status: 413 });

    const store = getPhotoStore();
    const result = await store.put(
      row.job_id,
      token,
      kindRaw as PhotoKind,
      buffer,
      'image/jpeg',
      vehicleNumber,
    );

    // Return ref — client passes back on submit-claim for DB linkage.
    return NextResponse.json({
      success: true,
      data: {
        attachmentRef: await signRunnerAttachment({ ...result, mimeType: 'image/jpeg', kind: kindRaw as PhotoKind, jobId: row.job_id, token }),
        kind: kindRaw,
        storageType: result.storageType,
        storagePath: result.storagePath,
        mimeType: result.mimeType,
        sizeBytes: result.sizeBytes,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Upload failed',
      },
      { status: 500 },
    );
  }
}
