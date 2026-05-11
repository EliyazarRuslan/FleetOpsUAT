import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';
import path from 'path';
import fs from 'fs/promises';

const STORAGE_ROOT = process.env.FILE_STORAGE_ROOT || './storage';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { id } = await params;

    const photo = await db.photo.findUnique({ where: { id } });
    if (!photo) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

    const fullPath = path.join(STORAGE_ROOT, photo.filename);

    try {
      // eslint-disable-next-line react-doctor/server-hoist-static-io -- dynamic per-request photo file resolved from DB lookup; cannot hoist to module scope
      const buffer = await fs.readFile(fullPath);
      return new NextResponse(buffer, {
        headers: {
          'Content-Type': photo.mimeType,
          'Cache-Control': 'private, max-age=3600, must-revalidate',
          'Content-Length': String(buffer.length),
        },
      });
    } catch {
      return NextResponse.json({ success: false, error: 'File not found on disk' }, { status: 404 });
    }
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to serve photo' }, { status: 500 });
  }
}
