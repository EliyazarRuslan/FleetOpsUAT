import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { searchQuerySchema } from '@/server/search/schema';
import { runSearch } from '@/server/search';
import { searchParamsRecord } from '@/server/vehicleHistory/query';

/** Per-user, permission-filtered results: never cache anywhere. */
const NO_STORE = { 'Cache-Control': 'no-store' };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/**
 * GET /api/search?q=SBA12&limit=5
 *
 * Top-bar record search: vehicles by plate, Command Center jobs by ref /
 * Pitstop no. / exact plate, customers by code or name. Groups appear only
 * for modules the caller may view and that matched — a forbidden module is
 * indistinguishable from "no match", so there is no 403. 500 only when every
 * permitted entity failed; partial failures are listed in `failed`.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return json({ success: false, error: 'Not authenticated' }, 401);

    const parsed = searchQuerySchema.safeParse(searchParamsRecord(request.nextUrl.searchParams));
    if (!parsed.success) {
      return json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid query' }, 400);
    }
    const { q, limit } = parsed.data;

    const outcome = await runSearch(user, q, limit);
    if (outcome.attempted > 0 && outcome.failed.length === outcome.attempted) {
      return json({ success: false, error: 'Search is unavailable' }, 500);
    }
    return json({ success: true, data: { q, groups: outcome.groups, failed: outcome.failed } });
  } catch (error) {
    console.error('[search] request failed:', error);
    return json({ success: false, error: 'Search is unavailable' }, 500);
  }
}
