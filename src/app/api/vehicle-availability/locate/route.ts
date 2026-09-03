import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { rolesOf } from '@/types/auth';
import { canViewModule } from '@/server/fieldPermissions';
import { escapeLike, sourceTabToKey, type LocateHit, LOCATE_MIN_CHARS } from '@/lib/vehicleLocate';

const querySchema = z.object({ q: z.string().trim().min(LOCATE_MIN_CHARS).max(30) });

const PER_SOURCE_LIMIT = 25;

/**
 * GET /api/vehicle-availability/locate?q=SNJ
 *
 * Universal search behind the Vehicle Availability & Replacement page: which
 * tab(s) hold a plate. Looks across the replacement pool, every availability
 * register bucket and the standby pointer list; returns one hit per
 * (vehicle, tab). Read permission = view on vehicle-availability.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'vehicle-availability'))) {
      return NextResponse.json({ success: false, error: 'No permission to view vehicle availability' }, { status: 403 });
    }

    const parsed = querySchema.safeParse({ q: new URL(request.url).searchParams.get('q') ?? '' });
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: `Query must be ${LOCATE_MIN_CHARS}–30 characters` }, { status: 400 });
    }
    const like = `%${escapeLike(parsed.data.q.toUpperCase())}%`;

    const pool = await getReadPool();
    const bind = () => pool.request().input('q', sql.NVarChar(40), like).input('top', sql.Int, PER_SOURCE_LIMIT);

    const [poolRows, availRows, standbyRows] = await Promise.all([
      bind().query<{ vehicle: string; status: string | null; allocation: string | null }>(
        `SELECT TOP (@top) vehicle, status, allocation
         FROM fc_replacement_pool
         WHERE UPPER(vehicle) LIKE @q
         ORDER BY vehicle`,
      ),
      bind().query<{ vehicle_no: string; source_tab: string; status: string | null; category: string | null }>(
        `SELECT TOP (@top) vehicle_no, source_tab, status, category
         FROM fc_vehicle_availability
         WHERE UPPER(vehicle_no) LIKE @q
         ORDER BY vehicle_no, source_tab`,
      ),
      bind().query<{ vehicle_no: string; category: string | null }>(
        `SELECT TOP (@top) vehicle_no, category
         FROM fc_standby_vehicles
         WHERE UPPER(vehicle_no) LIKE @q
         ORDER BY vehicle_no`,
      ),
    ]);

    const hits: LocateHit[] = [
      ...poolRows.recordset.map((r) => ({
        vehicleNo: r.vehicle.toUpperCase(),
        tab: 'pool' as const,
        status: r.status ?? null,
        detail: r.allocation ?? null,
      })),
      ...availRows.recordset.flatMap((r) => {
        const tab = sourceTabToKey(r.source_tab);
        return tab ? [{ vehicleNo: r.vehicle_no.toUpperCase(), tab, status: r.status ?? null, detail: r.category ?? null }] : [];
      }),
      ...standbyRows.recordset.map((r) => ({
        vehicleNo: r.vehicle_no.toUpperCase(),
        tab: 'standby' as const,
        status: null,
        detail: r.category ?? null,
      })),
    ];

    return NextResponse.json({ success: true, data: hits }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[vehicle-availability/locate GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to search vehicles' }, { status: 500 });
  }
}
