import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { db } from '@/server/db';
import path from 'path';
import fs from 'fs/promises';
import { resolveServedBytes, responseHeadersFor } from '@/server/sharepoint/serve';
import { findSharePointByAppUrl } from '@/server/sharepoint/mapping';
import { isVideoMime } from '@/lib/mediaKind';
import { streamLocalFile, streamSharePointFile } from '@/server/media/rangeServe';

const STORAGE_ROOT = process.env.FILE_STORAGE_ROOT || './storage';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    const mobileUser = user ? null : await getMobileUserFromRequest(request);
    if (!user && !mobileUser) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const { id } = await params;
    const appUrl = `/api/uploads/${id}`;

    // Video → Range-capable streaming; photos keep the buffered path.
    const mapped = await findSharePointByAppUrl(appUrl);
    if (mapped && isVideoMime(mapped.contentType)) {
      return streamSharePointFile(mapped.driveItemId, mapped.contentType!, request.headers.get('range'), request.method);
    }
    if (!mapped) {
      const videoRow = await db.photo.findUnique({ where: { id } });
      if (videoRow && isVideoMime(videoRow.mimeType)) {
        const streamed = await streamLocalFile(
          path.join(STORAGE_ROOT, videoRow.filename),
          videoRow.mimeType!,
          request.headers.get('range'),
          request.method,
        );
        if (streamed) return streamed;
      }
    }

    const fromSp = await resolveServedBytes({ appUrl });
    if (fromSp) {
      return new NextResponse(new Uint8Array(fromSp.buffer), {
        headers: responseHeadersFor(fromSp.contentType, fromSp.buffer.length),
      });
    }

    const photo = await db.photo.findUnique({ where: { id } });
    if (!photo) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

    const byStorage = await resolveServedBytes({ storageSubPath: photo.filename });
    if (byStorage) {
      return new NextResponse(new Uint8Array(byStorage.buffer), {
        headers: responseHeadersFor(
          photo.mimeType || byStorage.contentType,
          byStorage.buffer.length,
        ),
      });
    }

    const fullPath = path.join(STORAGE_ROOT, photo.filename);
    try {
      const buffer = await fs.readFile(fullPath);
      return new NextResponse(buffer, {
        headers: responseHeadersFor(photo.mimeType, buffer.length),
      });
    } catch {
      return NextResponse.json({ success: false, error: 'File not found on disk' }, { status: 404 });
    }
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to serve photo' }, { status: 500 });
  }
}
