import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { FLIGHT_NO_RE, normalizeFlightNo } from '@/lib/limousineTrip';
import { airLabsError, parseAirLabsFlight, type FlightStatus } from '@/lib/flightStatus';

/** Per-flight cache — the free AirLabs plan is 1,000 requests/month. */
const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; data: FlightStatus | null }>();

// GET ?flight=SQ321 — live status of the flight's current/next leg (AirLabs).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

  const flight = normalizeFlightNo(request.nextUrl.searchParams.get('flight') ?? '');
  if (!FLIGHT_NO_RE.test(flight)) {
    return NextResponse.json({ success: false, error: 'Flight number must look like SQ321' }, { status: 400 });
  }

  const key = process.env.AIRLABS_API_KEY;
  if (!key) {
    return NextResponse.json({ success: false, error: "Flight tracking isn't set up — add AIRLABS_API_KEY" }, { status: 503 });
  }

  const hit = cache.get(flight);
  if (hit && Date.now() - hit.at < TTL_MS) {
    return hit.data
      ? NextResponse.json({ success: true, data: hit.data, cached: true })
      : NextResponse.json({ success: false, error: `No live data for ${flight}` }, { status: 404 });
  }

  try {
    const url = `https://airlabs.co/api/v9/flight?flight_iata=${encodeURIComponent(flight)}&api_key=${encodeURIComponent(key)}`;
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const json: unknown = await res.json().catch(() => null);

    // Provider errors (bad key, quota, outage) can arrive with HTTP 200 — never
    // cache them as "no such flight".
    const providerError = airLabsError(json);
    if (providerError || !res.ok) {
      console.error('[flight-status] AirLabs error:', res.status, providerError);
      return NextResponse.json({ success: false, error: `Flight lookup failed — ${providerError ?? 'try again shortly'}` }, { status: 502 });
    }

    const data = parseAirLabsFlight(json);
    if (!data) {
      // "Not found" is a real answer — cache it too, so retries don't burn quota.
      cache.set(flight, { at: Date.now(), data: null });
      return NextResponse.json({ success: false, error: `No live data for ${flight}` }, { status: 404 });
    }

    cache.set(flight, { at: Date.now(), data });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[flight-status] lookup failed:', error);
    return NextResponse.json({ success: false, error: 'Flight lookup failed — try again shortly' }, { status: 502 });
  }
}
