import type { FleetLive, SpeedBand } from './useTrafficFeeds';

/** A field-staff marker's shape, minus the Leaflet icon (built at the call site). */
export interface FleetMarkerData {
  key: string;
  position: [number, number];
  userName: string;
  vehicle: string | null;
  vehicleModel: string | null;
  jobNumber: string | null;
  /** ISO time of the position fix. */
  at: string;
  ageMin: number;
  stale: boolean;
}

export const STALE_AFTER_MS = 10 * 60_000;

export function minutesAgo(iso: string, now: number): number {
  return Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
}

/**
 * Congested links drawn last (on top); smooth roads thin, jams thick.
 *
 * LTA DataMall repeats segments (same road + coords, e.g. one per
 * direction/lane) — dedupe on the composite the render keys use, else React
 * throws duplicate-key errors and may drop polylines.
 */
export function dedupeAndSortBands(bands: SpeedBand[]): SpeedBand[] {
  const seen = new Set<string>();
  return bands
    .filter((b) => {
      const k = `${b.roadName}-${b.startLat}-${b.startLon}-${b.endLat}-${b.endLon}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => b.band - a.band);
}

/** Shapes the raw fleet feed into renderable marker data (icon built by the caller). */
export function buildFleetMarkers(live: FleetLive[], fleetUpdatedAt: number): FleetMarkerData[] {
  return live.map((f, i) => ({
    key: `fleet-${f.userName}-${f.at}-${i}`,
    position: [f.lat, f.lon],
    userName: f.userName,
    vehicle: f.vehicle,
    vehicleModel: f.vehicleModel,
    jobNumber: f.jobNumber,
    at: f.at,
    ageMin: minutesAgo(f.at, fleetUpdatedAt),
    stale: fleetUpdatedAt - new Date(f.at).getTime() > STALE_AFTER_MS,
  }));
}
