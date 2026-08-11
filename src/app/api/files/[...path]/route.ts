import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import path from 'path';
import { resolveServedBytes, responseHeadersFor } from '@/server/sharepoint/serve';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const { path: pathSegments } = await params;
    const filePath = pathSegments.join('/');
    const appUrl = `/api/files/${filePath}`;

    const resolved = await resolveServedBytes({
      appUrl,
      storageSubPath: filePath,
    });
    if (!resolved) {
      return NextResponse.json({ success: false, error: 'File not found' }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(resolved.buffer), {
      headers: responseHeadersFor(resolved.contentType, resolved.buffer.length),
    });
  } catch (err) {
    console.error('GET /api/files/[...path] error:', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
