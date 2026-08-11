import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';
import crypto from 'crypto';
import { mapExtraAppUrl, putStorageFile } from '@/server/sharepoint/store';

const MAX_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const ALLOWED_CATEGORIES = ['general', 'vehicle', 'breakdown', 'workshop', 'inspection', 'photos'];

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const rawCategory = (formData.get('category') as string) || 'general';
    const category = ALLOWED_CATEGORIES.includes(rawCategory) ? rawCategory : 'general';
    const vehicleId = formData.get('vehicleId') as string | null;
    const breakdownCaseId = formData.get('breakdownCaseId') as string | null;
    const workshopJobId = formData.get('workshopJobId') as string | null;
    const caption = formData.get('caption') as string | null;

    if (!file) {
      return NextResponse.json({ success: false, error: 'No file provided' }, { status: 400 });
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json({ success: false, error: `File type ${file.type} not allowed. Use JPEG, PNG, or WebP.` }, { status: 400 });
    }

    if (file.size > MAX_SIZE) {
      return NextResponse.json({ success: false, error: 'File too large. Maximum 10MB.' }, { status: 400 });
    }

    const ext = EXT_BY_MIME[file.type] ?? 'jpg';
    const hash = crypto.randomBytes(8).toString('hex');
    const filename = `${Date.now()}-${hash}.${ext}`;
    const subPath = `photos/${category}/${filename}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    let vehicleNumber: string | null = null;
    if (vehicleId) {
      const v = await db.vehicle.findUnique({
        where: { id: vehicleId },
        select: { vehicleNumber: true },
      });
      vehicleNumber = v?.vehicleNumber ?? null;
    }

    const stored = await putStorageFile({
      buffer,
      mimeType: file.type,
      category,
      vehicleNumber,
      subPath,
    });

    const photo = await db.photo.create({
      data: {
        vehicleId,
        breakdownCaseId,
        workshopJobId,
        category,
        filename: stored.subPath,
        mimeType: file.type,
        sizeBytes: file.size,
        caption,
        uploadedByUserId: user.userId,
      },
    });

    const url = `/api/uploads/${photo.id}`;
    if (stored.driveItemId) {
      await mapExtraAppUrl({
        driveItemId: stored.driveItemId,
        appUrl: url,
        vehicleNumber,
        category,
        contentType: file.type,
      });
    }

    if (vehicleId) {
      await db.vehicleEvent.create({
        data: {
          vehicleId,
          actorUserId: user.userId,
          eventType: 'PHOTO_UPLOADED',
          eventSummary: `Photo uploaded: ${category}${caption ? ` — ${caption}` : ''}`,
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        id: photo.id,
        filename: photo.filename,
        url,
        category,
        sizeBytes: file.size,
      },
    }, { status: 201 });
  } catch (error) {
    console.error('[uploads POST]', error);
    return NextResponse.json({ success: false, error: 'Upload failed' }, { status: 500 });
  }
}
