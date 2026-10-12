import { rolesOf } from '@/types/auth';
import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { canViewModule } from '@/server/fieldPermissions';
import { scopeFilter } from '../listingFilters';
import { cceFacets, servicingFacets, typeFacets, type RawCount } from './facets';

/** Grouping columns are constants (never user input). */
const FACET_COLUMNS = { types: 'vehicle_type', servicing: 'servicing_overdue', cces: 'cce_customer' } as const;

/**
 * GET /api/fleet/facets — read-only filter options for the Fleet Listing
 * tabs, built from the data: vehicle types (normalised), every servicing
 * level and every CCE code, each with its row count. Optional `customer` /
 * `excludeCustomer` scope the counts to the tab (IDLE / assigned only).
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'fleet-listing'))) {
      return NextResponse.json({ success: false, error: 'No permission to view fleet listing' }, { status: 403 });
    }
    const { conditions, params } = scopeFilter(new URL(request.url).searchParams);
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const pool = await getReadPool();
    const group = async (column: string): Promise<RawCount[]> => {
      const req = pool.request();
      for (const p of params) req.input(p.name, sql.VarChar(p.size), p.value);
      const res = await req.query(`SELECT ${column} AS value, COUNT(*) AS count FROM fc_fleet_listing ${where} GROUP BY ${column}`);
      return res.recordset as RawCount[];
    };
    const [types, servicing, cces] = await Promise.all([
      group(FACET_COLUMNS.types),
      group(FACET_COLUMNS.servicing),
      group(FACET_COLUMNS.cces),
    ]);
    return NextResponse.json({
      success: true,
      data: { types: typeFacets(types), servicing: servicingFacets(servicing), cces: cceFacets(cces) },
    });
  } catch (err) {
    console.error('[fleet facets]', err);
    return NextResponse.json({ success: false, error: 'Failed to load filter options' }, { status: 500 });
  }
}
