import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { getPhotoStore } from '@/lib/photoStore';
import { sanitizeRunnerImage } from '@/server/runnerAttachments';
import type { Role } from '@/types/auth';

const ALLOWED_ROLES: Role[] = [
  'super_admin',
  'branch_manager',
  'customer_service',
  'rental_officer',
  'traffic_controller',
  'cce',
  'finance',
];

type PhotoRow = {
  storage_type: string;
  storage_path: string;
  mime_type: string | null;
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!ALLOWED_ROLES.includes(user.role)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;
    const pid = parseInt(id);
    if (!Number.isFinite(pid) || pid <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    }

    const pool = await getPool();
    const r = await pool
      .request()
      .input('id', sql.Int, pid)
      .query<PhotoRow>(`
        SELECT storage_type, storage_path, mime_type
        FROM fc_runner_submission_photos
        WHERE id = @id
      `);
    const row = r.recordset[0];
    if (!row) return NextResponse.json({ success: false, error: 'Photo not found' }, { status: 404 });

    const store = getPhotoStore();
    // For LOCAL storage, use the default store. For ONEDRIVE, swap as needed.
    // (Cross-type fetch across different active stores would need per-row store lookup — future work.)
    if (row.storage_type !== store.type()) {
      return NextResponse.json(
        { success: false, error: `Photo stored on ${row.storage_type}, current store is ${store.type()}` },
        { status: 409 },
      );
    }

    let buffer: Buffer;
    try { buffer = await sanitizeRunnerImage(await store.get(row.storage_path)); }
    catch { return NextResponse.json({ success: false, error: 'Invalid stored image' }, { status: 415 }); }
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Content-Disposition': 'inline; filename="runner-photo.jpg"',
        'Cache-Control': 'private, max-age=60',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
