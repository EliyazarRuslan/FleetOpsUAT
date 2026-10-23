import { NextResponse, type NextRequest } from 'next/server';
import { incidentExportRow } from '@/lib/accidents/incidentExport';
import { incidentQuerySchema } from '@/lib/accidents/incidentList';
import { objectsToRows, writeWorkbook } from '@/lib/spreadsheet';
import { todaySg } from '@/lib/sgTime';
import { exportIncidents } from '@/server/accidents/web/incidents';
import { fail, staffAccidentRoute } from '@/server/accidents/web/http';

/**
 * GET /api/accidents/incidents/export — the filtered Incidents register as
 * .xlsx (same filters as the list, no paging, capped). Module view only, like
 * the register itself; no NRIC or statement content is exported.
 */
export async function GET(request: NextRequest) {
  return staffAccidentRoute(request, 'incidents-export', null, async () => {
    const parsed = incidentQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? 'Invalid filters', { code: 'INVALID' });
    const rows = await exportIncidents(parsed.data);
    const buffer = await writeWorkbook([{ name: 'Incidents', rows: objectsToRows(rows.map(incidentExportRow)) }]);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="fleetops_accident_incidents_${todaySg()}.xlsx"`,
        'Cache-Control': 'private, no-store',
      },
    });
  });
}
