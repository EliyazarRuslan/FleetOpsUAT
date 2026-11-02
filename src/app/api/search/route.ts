import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { searchQuerySchema } from '@/server/search/schema';
import { runSearch } from '@/server/search';
import { searchParamsRecord } from '@/server/vehicleHistory/query';

/** Per-user, permission-filtered results: never cache anywhere. */
const NO_STORE = { 'Cache-Control': 'no-store' };

/** Per-user cap: generous for debounced typing, stops a scripted scrape. */
const SEARCH_RATE_LIMIT = { max: 30, windowMs: 10_000 };

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/**
 * GET /api/search?q=SBA12&limit=5
 *
 * Top-bar record search: vehicles by plate, Command Center jobs by ref /
 * Pitstop no. / exact plate, customers by code or name. Groups appear only
 * for modules the caller may view and that matched — a forbidden module is
 * indistinguishable from "no match", so there is no 403. 500 only when every
 * permitted entity failed; partial failures are listed in `failed`. 429 (with
 * Retry-After) past SEARCH_RATE_LIMIT per user.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return json({ success: false, error: 'Not authenticated' }, 401);

    const rate = await checkRateLimit(`search:user:${user.userId}`, SEARCH_RATE_LIMIT);
    if (!rate.allowed) {
      return json(
        { success: false, error: 'Too many searches. Try again shortly.' },
        429,
        { 'Retry-After': String(Math.max(1, Math.ceil(rate.resetIn / 1000))) },
      );
    }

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
