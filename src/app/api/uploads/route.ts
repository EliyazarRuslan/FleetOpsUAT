import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { db } from '@/server/db';
import path from 'path';
import fs from 'fs/promises';
import crypto from 'crypto';

const STORAGE_ROOT = process.env.FILE_STORAGE_ROOT || './storage';
const MAX_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
// Extension comes from the validated MIME type, never from the client filename —
// `name.split('.').pop()` let a crafted name traverse out of the photos dir.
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

    // Generate unique filename
    const ext = EXT_BY_MIME[file.type] ?? 'jpg';
    const hash = crypto.randomBytes(8).toString('hex');
    const filename = `${Date.now()}-${hash}.${ext}`;
    const subDir = `photos/${category}`;
    const fullDir = path.join(STORAGE_ROOT, subDir);
    const fullPath = path.join(fullDir, filename);

    // Ensure directory exists
    await fs.mkdir(fullDir, { recursive: true });

    // Write file to disk
    const buffer = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(fullPath, buffer);

    // Save record to DB
    const photo = await db.photo.create({
      data: {
        vehicleId,
        breakdownCaseId,
        workshopJobId,
        category,
        filename: `${subDir}/${filename}`,
        mimeType: file.type,
        sizeBytes: file.size,
        caption,
        uploadedByUserId: user.userId,
      },
    });

    // Log event if vehicle linked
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
        url: `/api/uploads/${photo.id}`,
        category,
        sizeBytes: file.size,
      },
    }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ success: false, error: 'Upload failed' }, { status: 500 });
  }
}
