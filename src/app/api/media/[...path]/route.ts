import { NextRequest, NextResponse } from 'next/server';
import path from 'node:path';
import fs from 'node:fs/promises';
import { uploadsRoot } from '@/lib/runtimeRoots';
import { resolveServedBytes, responseHeadersFor } from '@/server/sharepoint/serve';
import { findSharePointByAppUrl } from '@/server/sharepoint/mapping';
import { isVideoMime, isVideoUrl, mimeForExtension } from '@/lib/mediaKind';
import { streamLocalFile, streamSharePointFile } from '@/server/media/rangeServe';
import { isOriginalUploadPath } from '@/lib/vehicleCondition/originals';
import { isAccidentUploadPath } from '@/lib/accidents/uploads';
import { canThumbnail, parseThumbWidth, thumbnailFor, type ThumbWidth } from '@/server/media/thumbnail';

/**
 * GET /api/media/[...path]
 *
 * Serves runtime-uploaded photos. Prefer SharePoint mapping when present;
 * fall back to public/uploads on disk (legacy).
 *
 * `?w=160|320|640` returns a small WebP copy of a photo for tiles (see
 * thumbUrl). Anything that cannot be resized is served as the original.
 */

async function bytesResponse(
  appUrl: string,
  buffer: Buffer,
  contentType: string,
  thumbWidth: ThumbWidth | null,
): Promise<NextResponse> {
  const thumb = thumbWidth && canThumbnail(contentType) ? await thumbnailFor(appUrl, buffer, thumbWidth) : null;
  const body = thumb?.buffer ?? buffer;
  return new NextResponse(new Uint8Array(body), {
    headers: responseHeadersFor(thumb?.contentType ?? contentType, body.length),
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  try {
    const segments = (await params).path ?? [];
    if (segments.length === 0) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    if (segments.some((s) => !s || s === '.' || s === '..' || s.includes('\0') || /[\\/]/.test(s))) {
      return NextResponse.json({ success: false, error: 'Invalid path' }, { status: 400 });
    }
    // Condition-photo originals carry full EXIF; accident statement files
    // carry NRIC / IC copies; damage settlement PDFs carry customer data —
    // access-checked routes only (isAccidentUploadPath = every private bucket).
    if (isOriginalUploadPath(segments) || isAccidentUploadPath(segments)) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    const appUrl = `/uploads/${segments.join('/')}`;

    // Video → Range-capable streaming (Safari/iOS will not play otherwise).
    // Images keep the buffered path below.
    if (isVideoUrl(appUrl)) {
      const rangeHeader = request.headers.get('range');
      const mapped = await findSharePointByAppUrl(appUrl);
      const contentType =
        (isVideoMime(mapped?.contentType) ? mapped?.contentType : null) ??
        mimeForExtension(path.extname(appUrl)) ??
        'application/octet-stream';
      if (mapped) {
        return streamSharePointFile(mapped.driveItemId, contentType, rangeHeader, request.method);
      }
      const root = path.resolve(uploadsRoot());
      const fullPath = path.resolve(root, ...segments);
      if (fullPath !== root && !fullPath.startsWith(`${root}${path.sep}`)) {
        return NextResponse.json({ success: false, error: 'Invalid path' }, { status: 400 });
      }
      const streamed = await streamLocalFile(fullPath, contentType, rangeHeader, request.method);
      if (streamed) return streamed;
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    const thumbWidth = parseThumbWidth(request.nextUrl.searchParams);
    const resolved = await resolveServedBytes({ appUrl });
    if (resolved) {
      return bytesResponse(appUrl, resolved.buffer, resolved.contentType, thumbWidth);
    }

    // Direct disk fallback (also covered by resolveServedBytes, but keep
    // explicit path for clarity when mapping table is missing).
    const root = path.resolve(uploadsRoot());
    const fullPath = path.resolve(root, ...segments);
    if (fullPath !== root && !fullPath.startsWith(`${root}${path.sep}`)) {
      return NextResponse.json({ success: false, error: 'Invalid path' }, { status: 400 });
    }
    try {
      const buffer = await fs.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      const contentType =
        {
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.png': 'image/png',
          '.gif': 'image/gif',
          '.webp': 'image/webp',
          '.heic': 'image/heic',
          '.heif': 'image/heif',
          '.pdf': 'application/pdf',
        }[ext] || 'application/octet-stream';
      return bytesResponse(appUrl, buffer, contentType, thumbWidth);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
      }
      throw err;
    }
  } catch (err) {
    console.error('[api/media] serve failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to serve file' }, { status: 500 });
  }
}
