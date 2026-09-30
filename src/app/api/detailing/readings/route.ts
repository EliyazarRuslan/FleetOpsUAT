import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { rolesOf } from '@/types/auth';
import { canViewModule } from '@/server/fieldPermissions';
import { listReadings } from '@/server/vehicleReadings/store';

/**
 * GET /api/detailing/readings?id=<jobId>
 * Dashboard checks on the job (mileage + fuel/EV + photo) for the Command
 * Center job details: customer vehicle at each visit Start, replacement at
 * handover and return. Spec: docs/superpowers/specs/2026-09-30-dashboard-readings-design.md
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'detailing'))) {
      return NextResponse.json({ success: false, error: 'No permission to view readings' }, { status: 403 });
    }
    const id = (request.nextUrl.searchParams.get('id') ?? '').trim().slice(0, 100);
    if (!id) return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });

    const readings = await listReadings(await getReadPool(), id);
    return NextResponse.json({ success: true, data: readings });
  } catch (err) {
    console.error('[detailing readings] failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to load readings' }, { status: 500 });
  }
}
