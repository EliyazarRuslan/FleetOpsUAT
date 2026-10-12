import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import { objectsToRows, writeWorkbook } from '@/lib/spreadsheet';
import { requireModuleAction } from '@/server/accessControl';
import { GENERIC_FLEET_TABS } from '@/components/fleet/tabs/genericFleetTabs';
import { GET as fleetList } from '../../route';
import { GET as movementList } from '../../movement-history/route';
import { GET as ltaList } from '../../lta-inspections/route';
import { GET as vepList } from '../../vep/route';
import { GET as obuList } from '../../obu/route';
import { GET as carTrackList } from '../../car-track/route';
import { GET as avpList } from '../../avp/route';
import { GET as recallList } from '../../recalls/route';
import { GET as cceAssignmentList } from '../../cce-assignment/route';
import { GET as fmpList } from '../../fmp/route';
import { fleetSheetRows, genericSheetRows, movementSheetRows } from '../exportRows';

type Row = Record<string, unknown>;
type ListHandler = (request: NextRequest) => Promise<Response>;

/** Each register's own GET, so the export sees exactly its rows and view permission. */
const GENERIC_SOURCES: Record<string, ListHandler> = {
  'lta-inspection': ltaList,
  vep: vepList,
  obu: obuList,
  'car-track': carTrackList,
  avp: avpList,
  recalls: recallList,
  'cce-assignment': cceAssignmentList,
  'fmp-servicing': fmpList,
};

/** Hard stop for paged sources (200 × 50 = 10,000 vehicles / 500 × 20 movements). */
const MAX_PAGES = 50;

class SourceError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function call(handler: ListHandler, request: NextRequest, path: string, query: URLSearchParams): Promise<{ data: Row[]; meta?: Record<string, number> }> {
  const res = await handler(new NextRequest(new URL(`${path}?${query}`, request.url), { headers: request.headers }));
  const body = (await res.json().catch(() => null)) as { success?: boolean; error?: string; data?: Row[]; meta?: Record<string, number> } | null;
  if (!res.ok || !body?.success) throw new SourceError(res.status >= 400 ? res.status : 500, body?.error ?? 'Export failed');
  return { data: body.data ?? [], meta: body.meta };
}

/** Every page of a paged list, in order. */
async function allPages(handler: ListHandler, request: NextRequest, path: string, base: URLSearchParams, sizeKey: string, size: number): Promise<Row[]> {
  const rows: Row[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const query = new URLSearchParams(base);
    query.set('page', String(page));
    query.set(sizeKey, String(size));
    const { data, meta } = await call(handler, request, path, query);
    rows.push(...data);
    const pages = meta?.totalPages ?? meta?.pageCount ?? 1;
    if (page >= pages || data.length === 0) break;
  }
  return rows;
}

/** CCE code → full name (fc_cce_users), for display-name columns. */
async function cceNames(): Promise<(code: string) => string> {
  const pool = await getReadPool();
  const res = await pool.request().query('SELECT cce, full_name FROM fc_cce_users WHERE cce IS NOT NULL');
  const map = new Map<string, string>();
  for (const r of res.recordset as Array<{ cce: string; full_name: string | null }>) {
    if (r.full_name?.trim()) map.set(r.cce.trim().toUpperCase(), r.full_name.trim());
  }
  return (code) => map.get(code.trim().toUpperCase()) ?? code;
}

const LISTING_PARAMS = ['customer', 'excludeCustomer', 'q', 'type', 'svc', 'cceIs', 'sort', 'dir'];

function pick(params: URLSearchParams, keys: readonly string[]): URLSearchParams {
  return new URLSearchParams(keys.flatMap((k) => (params.get(k) ? [[k, params.get(k) as string]] : [])));
}

async function sheetFor(tab: string, request: NextRequest): Promise<{ name: string; rows: Row[] } | null> {
  const params = request.nextUrl.searchParams;
  if (tab === 'cce-fleet-listing' || tab === 'idle-vehicle') {
    const vehicles = await allPages(fleetList, request, '/api/fleet', pick(params, LISTING_PARAMS), 'limit', 200);
    return { name: params.get('customer') === 'IDLE' ? 'Idle vehicles' : 'Fleet listing', rows: fleetSheetRows(vehicles, await cceNames()) };
  }
  if (tab === 'movement-history') {
    const rows = await allPages(movementList, request, '/api/fleet/movement-history', pick(params, ['q', 'sort', 'dir']), 'pageSize', 500);
    return { name: 'Vehicle movements', rows: movementSheetRows(rows) };
  }
  const config = GENERIC_FLEET_TABS[tab];
  const source = GENERIC_SOURCES[tab];
  if (!config || !source) return null;
  const { data } = await call(source, request, config.apiUrl, new URLSearchParams());
  const sheet = config.noun[1];
  return { name: sheet.charAt(0).toUpperCase() + sheet.slice(1), rows: genericSheetRows(data, config.columns, params, await cceNames()) };
}

/**
 * GET /api/fleet/export/[tab] — Excel of one Fleet tab as currently filtered
 * (`q`, `sort`, `dir`, and the listing's type / servicing / CCE / scope).
 * Needs the Fleet Listing `export` action; each source still checks its own
 * view permission.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ tab: string }> }) {
  try {
    const { tab } = await params;
    await requireModuleAction(request, 'fleet-listing', 'export', { legacyRoles: ['super_admin', 'branch_manager'] });
    const sheet = await sheetFor(tab, request);
    if (!sheet) return NextResponse.json({ success: false, error: `Unknown fleet tab: ${tab}` }, { status: 400 });
    const buffer = await writeWorkbook([{ name: sheet.name.slice(0, 31), rows: objectsToRows(sheet.rows) }]);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="fleetops_fleet_${tab}_${todaySg()}.xlsx"`,
      },
    });
  } catch (error) {
    if (error instanceof AuthError || error instanceof SourceError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[fleet export]', error);
    return NextResponse.json({ success: false, error: 'Export failed' }, { status: 500 });
  }
}
