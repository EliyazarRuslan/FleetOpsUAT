import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { db } from '@/server/db';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const driver = url.searchParams.get('driver');
    const status = url.searchParams.get('status');

    const where: Record<string, unknown> = {};
    if (driver) where.driverName = driver;
    if (status) where.status = status;

    const incentives = await db.incentive.findMany({
      where,
      orderBy: { earnedAt: 'desc' },
      take: 200,
    });

    // Summary per driver
    const byDriver = new Map<string, { total: number; pending: number; paid: number; count: number }>();
    for (const inc of incentives) {
      const d = byDriver.get(inc.driverName) ?? { total: 0, pending: 0, paid: 0, count: 0 };
      d.total += inc.amount;
      d.count++;
      if (inc.status === 'PENDING') d.pending += inc.amount;
      if (inc.status === 'PAID') d.paid += inc.amount;
      byDriver.set(inc.driverName, d);
    }

    return NextResponse.json({
      success: true,
      data: incentives,
      summary: Object.fromEntries(byDriver),
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load incentives' }, { status: 500 });
  }
}
