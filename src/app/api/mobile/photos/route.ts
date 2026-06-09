import { NextRequest, NextResponse } from 'next/server';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { db } from '@/server/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

/**
 * POST /api/mobile/photos  (multipart/form-data)
 *
 * Generic mobile photo upload used by PhotoUploadWorker. Fields:
 *   - `photo`    (required) the image file
 *   - `reportId` (optional) remote breakdown_reports.id to attach to — when
 *     present the photo is linked so it surfaces on the web Recoveries card.
 *
 * Returns { success, data: "<publicUrl>" } — the worker stores `data` as the
 * remote photo reference.
 */
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set<string>([
  'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
]);

function extensionFor(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
    case 'image/jpg': return 'jpg';
    case 'image/png': return 'png';
    case 'image/webp': return 'webp';
    case 'image/heic': return 'heic';
    case 'image/heif': return 'heif';
    default: return 'jpg';
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getMobileUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ success: false, error: 'Expected multipart/form-data' }, { status: 400 });
    }

    const entry = form.get('photo');
    if (!entry || typeof entry === 'string') {
      return NextResponse.json({ success: false, error: 'Missing photo field' }, { status: 400 });
    }
    const file = entry as File;
    if (file.size <= 0) {
      return NextResponse.json({ success: false, error: 'Empty file' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ success: false, error: 'File exceeds 10MB limit' }, { status: 413 });
    }

    const mime = (file.type || '').toLowerCase() || 'image/jpeg';
    if (!ALLOWED_MIME.has(mime)) {
      return NextResponse.json({ success: false, error: `Unsupported file type: ${mime}` }, { status: 415 });
    }

    // Optional linkage to a breakdown report (verified to belong to this user).
    const reportIdRaw = form.get('reportId');
    const reportId = typeof reportIdRaw === 'string' && reportIdRaw.trim() ? reportIdRaw.trim() : null;
    let linkedReportId: string | null = null;
    if (reportId) {
      const report = await db.breakdownReport.findUnique({
        where: { id: reportId },
        select: { id: true, mobileUserId: true },
      });
      if (report && report.mobileUserId === user.id) linkedReportId = report.id;
    }

    const folder = linkedReportId ?? 'unlinked';
    const filename = `${randomUUID()}.${extensionFor(mime)}`;
    const dir = path.join(process.cwd(), 'public', 'uploads', 'breakdown-photos', folder);
    await fs.mkdir(dir, { recursive: true });
    const buffer = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(path.join(dir, filename), buffer);
    const publicUrl = `/uploads/breakdown-photos/${folder}/${filename}`;

    if (linkedReportId) {
      await db.breakdownReportPhoto.create({
        data: {
          breakdownReportId: linkedReportId,
          url: publicUrl,
          mimeType: mime,
          sizeBytes: buffer.length,
        },
      });
    }

    return NextResponse.json({ success: true, data: publicUrl }, { status: 201 });
  } catch (error) {
    console.error('[mobile-photos] Error:', error);
    return NextResponse.json({ success: false, error: 'Failed to upload photo' }, { status: 500 });
  }
}
