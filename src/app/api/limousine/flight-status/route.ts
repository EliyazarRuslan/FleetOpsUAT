import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest } from '@/lib/auth';
import { FLIGHT_NO_RE, normalizeFlightNo } from '@/lib/limousineTrip';
import { airLabsError, parseAirLabsFlight, type FlightStatus } from '@/lib/flightStatus';

/** Per-flight cache — the free AirLabs plan is 1,000 requests/month. */
const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; data: FlightStatus | null }>();

const bodySchema = z.object({ flight: z.string().max(20).optional().default('') });

function noLiveData(flight: string) {
  return NextResponse.json({ success: false, error: `No live data for ${flight}` }, { status: 404 });
}

function lookupFailed(detail: string | null) {
  return NextResponse.json({ success: false, error: `Flight lookup failed — ${detail ?? 'try again shortly'}` }, { status: 502 });
}

/** One AirLabs call. Fills the cache, so it is reached only from POST. */
async function lookupFlight(flight: string, key: string) {
  const url = `https://airlabs.co/api/v9/flight?flight_iata=${encodeURIComponent(flight)}&api_key=${encodeURIComponent(key)}`;
  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    const errorBody: unknown = await res.json().catch(() => null);
    const providerError = airLabsError(errorBody);
    console.error('[flight-status] AirLabs error:', res.status, providerError);
    return lookupFailed(providerError);
  }
  const json: unknown = await res.json().catch(() => null);

  // Provider errors (bad key, quota, outage) can arrive with HTTP 200 — never
  // cache them as "no such flight".
  const providerError = airLabsError(json);
  if (providerError) {
    console.error('[flight-status] AirLabs error:', res.status, providerError);
    return lookupFailed(providerError);
  }

  const data = parseAirLabsFlight(json);
  // "Not found" is a real answer — cache it too, so retries don't burn quota.
  cache.set(flight, { at: Date.now(), data });
  return data ? NextResponse.json({ success: true, data }) : noLiveData(flight);
}

// POST { flight: "SQ321" } — live status of the flight's current/next leg
// (AirLabs). POST, not GET: a lookup spends provider quota and fills the cache.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  const flight = normalizeFlightNo(parsed.success ? parsed.data.flight : '');
  if (!FLIGHT_NO_RE.test(flight)) {
    return NextResponse.json({ success: false, error: 'Flight number must look like SQ321' }, { status: 400 });
  }

  const key = process.env.AIRLABS_API_KEY;
  if (!key) {
    return NextResponse.json({ success: false, error: "Flight tracking isn't set up — add AIRLABS_API_KEY" }, { status: 503 });
  }

  const hit = cache.get(flight);
  if (hit && Date.now() - hit.at < TTL_MS) {
    return hit.data ? NextResponse.json({ success: true, data: hit.data, cached: true }) : noLiveData(flight);
  }

  try {
    return await lookupFlight(flight, key);
  } catch (error) {
    console.error('[flight-status] lookup failed:', error);
    return NextResponse.json({ success: false, error: 'Flight lookup failed — try again shortly' }, { status: 502 });
  }
}
