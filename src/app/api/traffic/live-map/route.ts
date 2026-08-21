import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { TRAFFIC_VIEW_ROLES } from '../access';

/**
 * GET /api/traffic/live-map
 *
 * Server-side proxy for LTA DataMall live traffic data (Singapore):
 *   - Traffic incidents (accidents, breakdowns, roadworks…)
 *   - Traffic speed bands (road-link congestion, 1=jammed → 4+=smooth)
 *   - Traffic camera snapshots
 *
 * The AccountKey stays server-side. Responses are cached in-process for
 * 60s (incidents/cameras) and 120s (speed bands — paginated v4 calls).
 */

const BASE = 'https://datamall2.mytransport.sg/ltaodataservice';

interface Incident {
  type: string;
  latitude: number;
  longitude: number;
  message: string;
}

interface Camera {
  id: string;
  latitude: number;
  longitude: number;
  imageUrl: string;
}

interface SpeedBand {
  roadName: string;
  band: number;
  startLat: number;
  startLon: number;
  endLat: number;
  endLon: number;
}

interface LivePayload {
  incidents: Incident[];
  cameras: Camera[];
  speedBands: SpeedBand[];
  fetchedAt: string;
}

let cache: { payload: LivePayload; at: number } | null = null;
let bandsCache: { bands: SpeedBand[]; at: number } | null = null;
const CACHE_MS = 60_000;
const BANDS_CACHE_MS = 120_000;

function getKey(): string {
  const key = process.env.LTA_DATAMALL_KEY;
  if (!key) throw new Error('LTA_DATAMALL_KEY not configured');
  return key;
}

async function lta<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { AccountKey: getKey(), accept: 'application/json' },
    // Avoid Next's fetch cache — we cache in-process with TTLs above.
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`LTA ${path} ${res.status}`);
  return (await res.json()) as T;
}

type LtaList<T> = { value: T[] };

async function fetchIncidents(): Promise<Incident[]> {
  const json = await lta<LtaList<Record<string, unknown>>>('/TrafficIncidents');
  return (json.value ?? []).flatMap((v) =>
    typeof v.Latitude === 'number' && typeof v.Longitude === 'number'
      ? [{
          type: String(v.Type ?? 'Incident'),
          latitude: v.Latitude,
          longitude: v.Longitude,
          message: String(v.Message ?? ''),
        }]
      : [],
  );
}

async function fetchCameras(): Promise<Camera[]> {
  const json = await lta<LtaList<Record<string, unknown>>>('/Traffic-Imagesv2');
  return (json.value ?? []).flatMap((v) =>
    typeof v.Latitude === 'number' && typeof v.Longitude === 'number'
      ? [{
          id: String(v.CameraID ?? ''),
          latitude: v.Latitude,
          longitude: v.Longitude,
          imageUrl: String(v.ImageLink ?? ''),
        }]
      : [],
  );
}

async function fetchSpeedBands(): Promise<SpeedBand[]> {
  if (bandsCache && Date.now() - bandsCache.at < BANDS_CACHE_MS) {
    return bandsCache.bands;
  }
  const bands: SpeedBand[] = [];
  // Paginated 500/page; hard stop at 30 pages (~15k links) as a safety net.
  for (let skip = 0; skip < 15_000; skip += 500) {
    const json = await lta<LtaList<Record<string, unknown>>>(
      `/v4/TrafficSpeedBands?$skip=${skip}`,
    );
    const page = json.value ?? [];
    for (const v of page) {
      const startLat = parseFloat(String(v.StartLat));
      const startLon = parseFloat(String(v.StartLon));
      const endLat = parseFloat(String(v.EndLat));
      const endLon = parseFloat(String(v.EndLon));
      if ([startLat, startLon, endLat, endLon].some(Number.isNaN)) continue;
      bands.push({
        roadName: String(v.RoadName ?? ''),
        band: Number(v.SpeedBand ?? 0),
        startLat, startLon, endLat, endLon,
      });
    }
    if (page.length < 500) break;
  }
  bandsCache = { bands, at: Date.now() };
  return bands;
}

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'traffic', { legacyRoles: TRAFFIC_VIEW_ROLES });

    if (cache && Date.now() - cache.at < CACHE_MS) {
      return NextResponse.json({ success: true, data: cache.payload });
    }

    // Fetch independently so one LTA outage doesn't blank the whole map.
    const settled = await Promise.allSettled([
      fetchIncidents(),
      fetchCameras(),
      fetchSpeedBands(),
    ]);
    const incidents = settled[0].status === 'fulfilled' ? settled[0].value : [];
    const cameras = settled[1].status === 'fulfilled' ? settled[1].value : [];
    const speedBands = settled[2].status === 'fulfilled' ? settled[2].value : [];
    for (const r of settled) {
      if (r.status === 'rejected') {
        console.error('[traffic live-map] partial feed failure:', r.reason);
      }
    }
    if (settled.every((r) => r.status === 'rejected')) {
      throw new Error('All LTA live-map feeds failed');
    }

    const payload: LivePayload = {
      incidents,
      cameras,
      speedBands,
      fetchedAt: new Date().toISOString(),
    };
    cache = { payload, at: Date.now() };

    return NextResponse.json({ success: true, data: payload });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[traffic live-map] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load live traffic data' },
      { status: 500 },
    );
  }
}
