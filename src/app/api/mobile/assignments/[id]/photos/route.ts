import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { removeDetailingJobPhoto } from '@/server/detailingPhotos';
import { getDetailingLock } from '@/server/mobile/completionLock';

const bodySchema = z.object({
  url: z.string().max(500).regex(/^\/(api\/)?uploads\//, 'Photo URL must be an /uploads/ path'),
});

/**
 * DELETE /api/mobile/assignments/:id/photos  { url }
 *
 * Detach a saved photo/video from a detailing job after the CCR realises the
 * wrong file went up. Reference-only: the URL leaves photo_urls, the Vehicle
 * Checklist slots and the visit pairs' photo lists; the stored bytes stay
 * (audit trail, and other records may still point at them). Same lock rules
 * as /save — a job that is finished for this CCR cannot be edited.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    const { id } = await params;
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }

    const lock = await getDetailingLock(id, mobileUser);
    if (lock === 'NOT_FOUND') {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }
    if (lock.locked) {
      return NextResponse.json({ success: false, error: lock.reason, code: 'JOB_COMPLETED' }, { status: 409 });
    }

    const result = await removeDetailingJobPhoto(id, parsed.data.url);
    if (result === 'NOT_FOUND') {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }
    if (!result.removed) {
      return NextResponse.json({ success: false, error: 'Photo is not attached to this job' }, { status: 404 });
    }
    console.info(`[mobile-assignments] ${mobileUser.email} removed photo ${parsed.data.url} from job ${id}`);
    return NextResponse.json({ success: true, data: { url: parsed.data.url } });
  } catch (error) {
    console.error('[mobile-assignments photos DELETE]', error);
    return NextResponse.json({ success: false, error: 'Failed to remove photo' }, { status: 500 });
  }
}
