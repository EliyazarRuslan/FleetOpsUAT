import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';

/** Proxy for OneMap's public Singapore address search — postal code or
 *  street/building text in, address suggestions out. Server-side so the
 *  browser never talks to the external host directly. */
const ONEMAP_SEARCH_URL = 'https://www.onemap.gov.sg/api/common/elastic/search';

interface OneMapResult {
  ADDRESS?: string;
  POSTAL?: string;
  BUILDING?: string;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const q = new URL(request.url).searchParams.get('q')?.trim() ?? '';
    if (q.length < 3) return NextResponse.json({ success: true, data: [] });
    if (q.length > 100) return NextResponse.json({ success: false, error: 'Query too long' }, { status: 400 });

    const upstream = new URL(ONEMAP_SEARCH_URL);
    upstream.searchParams.set('searchVal', q);
    upstream.searchParams.set('returnGeom', 'N');
    upstream.searchParams.set('getAddrDetails', 'Y');
    upstream.searchParams.set('pageNum', '1');

    const res = await fetch(upstream, {
      signal: AbortSignal.timeout(5000),
      next: { revalidate: 3600 },
    });
    if (!res.ok) throw new Error(`OneMap search failed (${res.status})`);
    const json = (await res.json()) as { results?: OneMapResult[] };

    const data = (json.results ?? []).slice(0, 8).flatMap((r) => {
      const address = r.ADDRESS?.trim() ?? '';
      if (!address) return [];
      return [{ address, postal: r.POSTAL && r.POSTAL !== 'NIL' ? r.POSTAL : '' }];
    });

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
