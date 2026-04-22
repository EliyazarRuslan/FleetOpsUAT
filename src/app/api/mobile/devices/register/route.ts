import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';

const registerSchema = z.object({
  deviceId: z.string().min(1).max(200),
  fcmToken: z.string().min(1).max(500),
  platform: z.string().max(20).optional(),
  appVersion: z.string().max(50).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await getMobileUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json(
        { success: false, error: 'Invalid request body' },
        { status: 400 },
      );
    }

    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    const { deviceId, fcmToken, platform, appVersion } = parsed.data;
    const now = new Date();

    await db.mobileDevice.upsert({
      where: {
        mobileUserId_deviceId: {
          mobileUserId: user.id,
          deviceId,
        },
      },
      create: {
        mobileUserId: user.id,
        deviceId,
        fcmToken,
        platform: platform || 'ANDROID',
        appVersion: appVersion || null,
        lastSeenAt: now,
      },
      update: {
        fcmToken,
        platform: platform || undefined,
        appVersion: appVersion || undefined,
        lastSeenAt: now,
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[mobile-devices-register] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to register device' },
      { status: 500 },
    );
  }
}
