'use client';

import { useQuery, type UseQueryResult } from '@tanstack/react-query';

export interface Incident {
  type: string;
  latitude: number;
  longitude: number;
  message: string;
}
export interface Camera {
  id: string;
  latitude: number;
  longitude: number;
  imageUrl: string;
}
export interface SpeedBand {
  roadName: string;
  band: number;
  startLat: number;
  startLon: number;
  endLat: number;
  endLon: number;
}
export interface LivePayload {
  incidents: Incident[];
  cameras: Camera[];
  speedBands: SpeedBand[];
  fetchedAt: string;
  datamallConfigured?: boolean;
}
export interface FleetLive {
  userName: string;
  vehicle: string | null;
  vehicleModel: string | null;
  /** Human-readable Detail ID / job number (not the internal cuid). */
  jobNumber: string | null;
  lat: number;
  lon: number;
  accuracy: number | null;
  at: string;
}
export interface FleetPayload {
  live: FleetLive[];
  heat: [number, number][];
}

/** Fetches `url` and unwraps the `{ success, data, error }` envelope shared by these routes. */
async function fetchEnvelope<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? 'Failed');
  }
  const json = await res.json();
  if (!json.success) throw new Error(json.error ?? 'Failed');
  return json.data as T;
}

/** LTA DataMall traffic feed — speed bands, incidents, cameras. */
export function useTrafficLiveFeed(): UseQueryResult<LivePayload> {
  return useQuery<LivePayload>({
    queryKey: ['traffic-live-map'],
    queryFn: () => fetchEnvelope<LivePayload>('/api/traffic/live-map'),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 55_000,
  });
}

/**
 * Live field-staff locations. Independent from the LTA query — one feed
 * failing must not break the other.
 */
export function useFleetLocations(): UseQueryResult<FleetPayload> {
  return useQuery<FleetPayload>({
    queryKey: ['fleet-locations'],
    queryFn: () => fetchEnvelope<FleetPayload>('/api/traffic/fleet-locations'),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 55_000,
  });
}
