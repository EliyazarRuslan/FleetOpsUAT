import { NextRequest, NextResponse } from 'next/server';
import { requireRole, AuthError } from '@/lib/auth';
import { syncVehiclesFromFabric } from '@/server/fabric/sync';

/** POST /api/fabric/sync — trigger a manual Fabric vehicle master sync (super_admin only) */
export async function POST(request: NextRequest) {
  try {
    await requireRole(request, ['super_admin']);

    if (!process.env.FABRIC_SQL_ENDPOINT) {
      return NextResponse.json(
        { success: false, error: 'Fabric SQL endpoint not configured' },
        { status: 503 },
      );
    }

    const result = await syncVehiclesFromFabric();

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status },
      );
    }
    return NextResponse.json(
      { success: false, error: 'Fabric sync failed' },
      { status: 500 },
    );
  }
}
