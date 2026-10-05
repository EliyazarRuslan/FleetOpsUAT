import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { todaySg } from '@/lib/sgTime';
import { buildWorkbook } from '@/server/reports/workbook';
import { getVehicleHistoryExport } from '@/server/vehicleHistory';
import {
  VEHICLE_HISTORY_EXPORT_ACTION, VEHICLE_HISTORY_MODULE, VEHICLE_HISTORY_ROLES,
} from '@/server/vehicleHistory/access';
import { buildVehicleHistorySheets } from '@/server/vehicleHistory/export';
import { exportQuerySchema, searchParamsRecord, typesOf } from '@/server/vehicleHistory/query';
import { normalizePlate } from '@/server/vehicleHistory/util';

/**
 * GET /api/vehicle-history/export?vehicle=SGX1234A&since=&types=a,b,c
 *
 * The filtered timeline as a workbook: one Timeline sheet plus one sheet per
 * event type, each carrying that type's own meta columns.
 */
export async function GET(request: NextRequest) {
  try {
    await requireModuleAction(
      request, VEHICLE_HISTORY_MODULE, VEHICLE_HISTORY_EXPORT_ACTION,
      { legacyRoles: VEHICLE_HISTORY_ROLES },
    );

    const parsed = exportQuerySchema.safeParse(searchParamsRecord(request.nextUrl.searchParams));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid query' },
        { status: 400 },
      );
    }

    const { vehicle, since, before, types } = parsed.data;
    const plate = normalizePlate(vehicle);
    const { summary, events, truncated } = await getVehicleHistoryExport({
      vehicle, since, before, types: typesOf(types),
    });

    const buffer = await buildWorkbook(buildVehicleHistorySheets(plate, summary, events, truncated));
    // Plate-derived, so strip anything that isn't plate-shaped before it
    // reaches a Content-Disposition header.
    const safePlate = plate.replace(/[^A-Z0-9-]/g, '') || 'vehicle';
    const filename = `fleetops-vehicle-history-${safePlate}-${todaySg()}.xlsx`;

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[vehicle-history] export failed:', error);
    return NextResponse.json({ success: false, error: 'Export failed' }, { status: 500 });
  }
}
