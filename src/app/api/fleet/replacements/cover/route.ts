import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getPool } from '@/lib/db';
import { resolveRoot, getActiveCover } from '@/server/replacements/chain';

/**
 * GET /api/fleet/replacements/cover?vehicle=<plate>
 *
 * Chain lookup for the Assign Replacement modal: resolves the ROOT contract
 * vehicle for the requested target (the target may itself be a covering
 * vehicle) and returns the currently-active cover, if any — so the UI can
 * explain "B currently covers A; assigning C releases B" before the swap.
 * A target that itself covers several roots comes back with root null and
 * `ambiguousRoots` — the caller must pick one.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const vehicle = (new URL(request.url).searchParams.get('vehicle') ?? '').trim();
    if (!vehicle || vehicle.length > 20) {
      return NextResponse.json({ success: false, error: 'vehicle required' }, { status: 400 });
    }

    const pool = await getPool();
    const resolution = await resolveRoot(pool, vehicle);
    if (resolution.kind === 'ambiguous') {
      return NextResponse.json({
        success: true,
        data: { requested: vehicle.toUpperCase(), root: null, activeCover: null, ambiguousRoots: resolution.roots },
      });
    }
    const root = resolution.root;
    const active = await getActiveCover(pool, root);

    return NextResponse.json({
      success: true,
      data: {
        requested: vehicle.toUpperCase(),
        root,
        activeCover: active ? active.coveringVehicle : null,
      },
    });
  } catch (err) {
    console.error('[replacements/cover]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
