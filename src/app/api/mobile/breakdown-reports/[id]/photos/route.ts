import { NextRequest, NextResponse } from 'next/server';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { db } from '@/server/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const UPLOAD_ROOT = path.join(process.cwd(), 'public', 'uploads', 'breakdown-photos');

const ALLOWED_MIME = new Set<string>([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

function extensionFor(fileName: string | undefined, mime: string | undefined): string {
  if (fileName) {
    const ext = path.extname(fileName).replace(/^\.+/, '').toLowerCase();
    if (ext && /^[a-z0-9]+$/.test(ext) && ext.length <= 5) return ext;
  }
  switch (mime) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/heic':
      return 'heic';
    case 'image/heif':
      return 'heif';
    default:
      return 'bin';
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getMobileUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const { id: reportId } = await params;
    if (!reportId) {
      return NextResponse.json(
        { success: false, error: 'Missing report id' },
        { status: 400 },
      );
    }

    const report = await db.breakdownReport.findUnique({
      where: { id: reportId },
      select: { id: true, mobileUserId: true },
    });
    if (!report) {
      return NextResponse.json(
        { success: false, error: 'Report not found' },
        { status: 404 },
      );
    }
    if (report.mobileUserId !== user.id) {
      return NextResponse.json(
        { success: false, error: 'Forbidden' },
        { status: 403 },
      );
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Expected multipart/form-data' },
        { status: 400 },
      );
    }

    const entry = form.get('file');
    if (!entry || typeof entry === 'string') {
      return NextResponse.json(
        { success: false, error: 'Missing file field' },
        { status: 400 },
      );
    }
    const file = entry as File;

    if (file.size <= 0) {
      return NextResponse.json(
        { success: false, error: 'Empty file' },
        { status: 400 },
      );
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { success: false, error: 'File exceeds 10MB limit' },
        { status: 413 },
      );
    }

    const mime = (file.type || '').toLowerCase() || 'application/octet-stream';
    if (!ALLOWED_MIME.has(mime)) {
      return NextResponse.json(
        { success: false, error: `Unsupported file type: ${mime}` },
        { status: 415 },
      );
    }

    const ext = extensionFor(file.name, mime);
    const filename = `${randomUUID()}.${ext}`;
    const reportDir = path.join(UPLOAD_ROOT, reportId);
    await fs.mkdir(reportDir, { recursive: true });

    const buffer = Buffer.from(await file.arrayBuffer());
    const absolutePath = path.join(reportDir, filename);
    await fs.writeFile(absolutePath, buffer);

    const publicUrl = `/uploads/breakdown-photos/${reportId}/${filename}`;

    const photo = await db.breakdownReportPhoto.create({
      data: {
        breakdownReportId: reportId,
        url: publicUrl,
        mimeType: mime,
        sizeBytes: buffer.length,
      },
      select: { id: true, url: true },
    });

    return NextResponse.json(
      { success: true, data: { id: photo.id, url: photo.url } },
      { status: 201 },
    );
  } catch (error) {
    console.error('[mobile-breakdown-report-photos] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to upload photo' },
      { status: 500 },
    );
  }
}
