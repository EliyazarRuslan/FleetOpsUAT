/**
 * Singapore geocoding via OneMap (free, no API key).
 *
 * - geocodeSg(text): best-effort forward geocode of a free-text place name.
 *   Defensive by design: trims, skips obvious non-places, caches in-process,
 *   times out after 5s, and returns null on any failure. Never throws.
 * - recordGeocodedPing(args): geocodes and inserts a GEOCODED row into
 *   fc_location_pings. Silent no-op on geocode miss; logs + swallows DB
 *   errors since callers are hot paths.
 */

import crypto from 'crypto';
import { getPool, sql } from '@/lib/db';

const ONEMAP_SEARCH_URL =
  'https://www.onemap.gov.sg/api/common/elastic/search';
const FETCH_TIMEOUT_MS = 5_000;
const CACHE_MAX_ENTRIES = 500;

/** Inputs that are clearly not geocodable places. */
const NON_PLACE_VALUES = new Set(['-', 'out', 'tba', 'nil']);

export interface GeocodeHit {
  lat: number;
  lon: number;
  matched: string;
}

interface OneMapResult {
  LATITUDE?: string;
  LONGITUDE?: string;
  ADDRESS?: string;
}

interface OneMapResponse {
  results?: OneMapResult[];
}

// In-process cache keyed by lowercased query. Caches misses (null) too so we
// don't hammer OneMap with the same junk input. FIFO eviction at the cap.
const cache = new Map<string, GeocodeHit | null>();

function cacheSet(key: string, value: GeocodeHit | null): void {
  if (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

export async function geocodeSg(text: string): Promise<GeocodeHit | null> {
  try {
    const query = (text ?? '').trim();
    if (query.length < 4) return null;
    if (NON_PLACE_VALUES.has(query.toLowerCase())) return null;

    const key = query.toLowerCase();
    if (cache.has(key)) return cache.get(key) ?? null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let json: OneMapResponse;
    try {
      const url =
        `${ONEMAP_SEARCH_URL}?searchVal=${encodeURIComponent(query)}` +
        `&returnGeom=Y&getAddrDetails=Y&pageNum=1`;
      const res = await fetch(url, {
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!res.ok) {
        cacheSet(key, null);
        return null;
      }
      json = (await res.json()) as OneMapResponse;
    } finally {
      clearTimeout(timer);
    }

    const first = json.results?.[0];
    const lat = parseFloat(String(first?.LATITUDE ?? ''));
    const lon = parseFloat(String(first?.LONGITUDE ?? ''));
    if (!first || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      cacheSet(key, null);
      return null;
    }

    const hit: GeocodeHit = { lat, lon, matched: String(first.ADDRESS ?? '') };
    cacheSet(key, hit);
    return hit;
  } catch {
    // Timeouts, network errors, malformed JSON — all soft failures.
    return null;
  }
}

export async function recordGeocodedPing(args: {
  text: string;
  vehicle?: string | null;
  jobId?: string | null;
}): Promise<void> {
  const hit = await geocodeSg(args.text);
  if (!hit) return; // silent no-op on geocode miss

  try {
    const pool = await getPool();
    await pool
      .request()
      .input('id', sql.NVarChar(100), `lp_${crypto.randomBytes(12).toString('hex')}`)
      .input('vehicle', sql.NVarChar(50), args.vehicle ?? null)
      .input('jobId', sql.NVarChar(100), args.jobId ?? null)
      .input('lat', sql.Float, hit.lat)
      .input('lon', sql.Float, hit.lon)
      .input('rawText', sql.NVarChar(500), args.text.trim().slice(0, 500))
      .query(`
        INSERT INTO fc_location_pings
          (id, source, mobile_user_id, user_name, vehicle, job_id, lat, lon, accuracy, raw_text)
        VALUES
          (@id, 'GEOCODED', NULL, NULL, @vehicle, @jobId, @lat, @lon, NULL, @rawText)
      `);
  } catch (error) {
    // Callers are hot paths — never let a ping insert break them.
    console.error('[geocode] recordGeocodedPing insert failed:', error);
  }
}
