import { fetchWithTimeout } from '@/server/http/fetchWithTimeout';

export interface TrafficCamera {
  id: string;
  latitude: number;
  longitude: number;
  imageUrl: string;
}

export const DATA_GOV_TRAFFIC_IMAGES_URL =
  'https://api.data.gov.sg/v1/transport/traffic-images';

/**
 * Map a data.gov.sg traffic-images payload to the live-map camera shape.
 * Used when LTA DataMall is unconfigured or the camera feed fails.
 */
export function mapDataGovTrafficImages(json: unknown): TrafficCamera[] {
  if (!json || typeof json !== 'object') return [];
  const items = (json as { items?: unknown }).items;
  if (!Array.isArray(items) || items.length === 0) return [];
  const first = items[0];
  if (!first || typeof first !== 'object') return [];
  const cameras = (first as { cameras?: unknown }).cameras;
  if (!Array.isArray(cameras)) return [];
  return cameras.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const c = raw as {
      camera_id?: unknown;
      image?: unknown;
      location?: { latitude?: unknown; longitude?: unknown };
    };
    const latitude = Number(c.location?.latitude);
    const longitude = Number(c.location?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
    return [{
      id: String(c.camera_id ?? ''),
      latitude,
      longitude,
      imageUrl: String(c.image ?? ''),
    }];
  });
}

export async function fetchDataGovCameras(): Promise<TrafficCamera[]> {
  const res = await fetchWithTimeout(DATA_GOV_TRAFFIC_IMAGES_URL, { cache: 'no-store', timeoutMs: 8_000 });
  if (!res.ok) throw new Error(`data.gov.sg traffic-images ${res.status}`);
  return mapDataGovTrafficImages(await res.json());
}
