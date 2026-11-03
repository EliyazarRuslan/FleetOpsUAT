/**
 * GET /api/mobile-users
 *
 * Returns active mobile_users for use in dispatch UIs (e.g. Recoveries page
 * "Dispatch" button). Web-cookie-gated via proxy.ts; mobile clients do NOT
 * call this — they have their own /api/mobile/* surface.
 *
 * Annotates each row with whether a matching web User row exists, so the UI
 * can warn the dispatcher that the driver currently cannot receive
 * assignments (the join is on email).
 */

import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';
import { withoutServiceAccounts } from '@/server/people/serviceAccounts';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 },
      );
    }

    const allMobileUsers = await db.mobileUser.findMany({
      where: { active: true },
      orderBy: { fullName: 'asc' },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        lastLoginAt: true,
      },
    });

    // Service / test logins never appear in a people picker.
    const mobileUsers = withoutServiceAccounts(allMobileUsers, (u) => ({ email: u.email, name: u.fullName }));
    if (mobileUsers.length === 0) {
      return NextResponse.json({ success: true, data: [] });
    }

    const webUsers = await db.user.findMany({
      where: { email: { in: mobileUsers.map((u) => u.email) } },
      select: { id: true, email: true },
    });
    const webByEmail = new Map(webUsers.map((u) => [u.email.toLowerCase(), u.id]));

    const data = mobileUsers.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      webUserId: webByEmail.get(u.email.toLowerCase()) ?? null,
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[mobile-users] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load mobile users' },
      { status: 500 },
    );
  }
}
