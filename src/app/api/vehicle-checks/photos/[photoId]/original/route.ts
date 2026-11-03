import { NextRequest, NextResponse } from 'next/server';
import path from 'node:path';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { isOriginalUploadPath } from '@/lib/vehicleCondition/originals';
import { requireModuleView } from '@/server/accessControl';
import { resolveServedBytes } from '@/server/sharepoint/serve';
import { VEHICLE_CHECKS_MODULE, VEHICLE_CHECKS_ROLES } from '@/server/vehicleCondition/access';
import { getConditionPhotoOriginalUrl } from '@/server/vehicleCondition/store.read';
import { isSafePhotoUrl } from '@/server/vehicleHistory/util';

/**
 * GET /api/vehicle-checks/photos/[photoId]/original
 *
 * Staff download of a condition photo's UNSTAMPED original (full EXIF: GPS,
 * device). The public media route refuses `*.orig.*`; this is the only way to
 * fetch one. Gate: `vehicle-checks` module view (legacy allowlist mirrors
 * Vehicle History — see server/vehicleCondition/access.ts). Never cached,
 * always an attachment, never sniffed.
 */
const photoIdSchema = z.uuid({ version: 'v4' });

const notFound = () => NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ photoId: string }> },
): Promise<Response> {
  try {
    await requireModuleView(request, VEHICLE_CHECKS_MODULE, { legacyRoles: VEHICLE_CHECKS_ROLES });
    const parsed = photoIdSchema.safeParse((await params).photoId);
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Invalid photo id' }, { status: 400 });

    const url = await getConditionPhotoOriginalUrl(parsed.data);
    if (!url || !isSafePhotoUrl(url) || !isOriginalUploadPath(url.split('/'))) return notFound();
    const file = await resolveServedBytes({ appUrl: url });
    if (!file) return notFound();

    const ext = path.extname(url).replace(/[^A-Za-z0-9.]/g, '') || '.bin';
    return new NextResponse(new Uint8Array(file.buffer), {
      headers: {
        'Content-Type': file.contentType || 'application/octet-stream',
        'Content-Length': String(file.buffer.length),
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `attachment; filename="${parsed.data}.orig${ext}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vehicle-checks] original photo failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to load photo' }, { status: 500 });
  }
}
