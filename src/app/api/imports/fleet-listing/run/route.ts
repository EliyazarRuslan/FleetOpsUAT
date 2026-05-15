/**
 * POST /api/imports/fleet-listing/run[?force=true]
 *
 * Thin HTTP wrapper around runFleetListingImport(). Manual button clicks
 * pass ?force=true so the operator's intent always runs a full sync; the
 * daily cron in server.ts calls the runner directly with force=false so it
 * skips when Maximo's count + max(statusdate) haven't moved.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { runFleetListingImport } from '@/server/imports/fleetListingImport';

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json(
      { success: false, error: 'Not authenticated' },
      { status: 401 },
    );
  }
  if (user.role !== 'super_admin') {
    return NextResponse.json(
      { success: false, error: 'Only super_admin may run fleet imports' },
      { status: 403 },
    );
  }

  // Manual button clicks always force a full sync. Pass force=false via the
  // request body or `?force=false` query string to opt in to skip-if-unchanged.
  const url = new URL(request.url);
  const queryForce = url.searchParams.get('force');
  const body = await request.json().catch(() => null);
  const force = queryForce === null
    ? body?.force !== false
    : queryForce !== 'false';

  const result = await runFleetListingImport({ force });

  if (result.status === 'ERROR') {
    return NextResponse.json(
      {
        success: false,
        error: result.errors[0] ?? 'Import failed',
        data: result,
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true, data: result });
}
