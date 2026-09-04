'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapContainer, TileLayer, Polyline, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.heat';

/**
 * Live Singapore traffic map — LTA DataMall via /api/traffic/live-map.
 *  - Speed bands: road links colored by congestion (red→green)
 *  - Incidents: pulsing markers with the LTA message
 *  - Cameras: click for the live snapshot image
 *  - Fleet: live staff positions via /api/traffic/fleet-locations
 *  - Heatmap: 7-day ping cloud (leaflet.heat)
 */

interface Incident { type: string; latitude: number; longitude: number; message: string }
interface Camera { id: string; latitude: number; longitude: number; imageUrl: string }
interface SpeedBand { roadName: string; band: number; startLat: number; startLon: number; endLat: number; endLon: number }
interface LivePayload {
  incidents: Incident[];
  cameras: Camera[];
  speedBands: SpeedBand[];
  fetchedAt: string;
  datamallConfigured?: boolean;
}
interface FleetLive { userName: string; vehicle: string | null; jobId: string | null; lat: number; lon: number; accuracy: number | null; at: string }
interface FleetPayload { live: FleetLive[]; heat: [number, number][] }

const SG_CENTER: [number, number] = [1.3521, 103.8198];

// LTA SpeedBand 1 (0–9 km/h) → 8 (≥70 km/h). The ramp endpoints are the design
// tokens — band 1 is --color-danger (#DC2626) and band 8 is --color-success
// (#15803D). The six interpolated stops stay literal: Leaflet writes these
// straight onto the SVG stroke attribute, so they can't be var() references.
const BAND_COLORS: Record<number, string> = {
  1: '#DC2626', 2: '#EF4444', 3: '#F59E0B', 4: '#FBBF24',
  5: '#A3E635', 6: '#4ADE80', 7: '#22C55E', 8: '#15803D',
};

interface BandPathOptions { color: string; weight: number; opacity: number }

// Stable per-band path options — same reference every render so react-leaflet
// doesn't re-style every Polyline on each poll. Congested links thick/opaque.
const BAND_PATH_OPTIONS: Record<number, BandPathOptions> = Object.fromEntries(
  Array.from({ length: 8 }, (_, idx) => {
    const band = idx + 1;
    return [band, {
      color: BAND_COLORS[band],
      weight: band <= 2 ? 5 : band <= 4 ? 4 : 2.5,
      opacity: band <= 4 ? 0.9 : 0.55,
    }];
  }),
);

const FALLBACK_PATH_OPTIONS: BandPathOptions = { color: '#9ca3af', weight: 2.5, opacity: 0.55 };

const INCIDENT_EMOJI: Record<string, string> = {
  'Accident': '💥',
  'Vehicle breakdown': '🚗',
  'Roadwork': '🚧',
  'Road Block': '🚫',
  'Heavy Traffic': '🐌',
  'Obstacle': '⚠️',
  'Flooding': '🌊',
  'Fire': '🔥',
};

function incidentIcon(type: string): L.DivIcon {
  const emoji = INCIDENT_EMOJI[type] ?? '⚠️';
  return L.divIcon({
    className: '',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#fff;border:2px solid #dc2626;box-shadow:0 1px 4px rgba(0,0,0,.3);font-size:14px;line-height:1">${emoji}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

const CAMERA_ICON = L.divIcon({
  className: '',
  html: `<div style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;background:#1f2937;box-shadow:0 1px 3px rgba(0,0,0,.3);font-size:11px;line-height:1">📷</div>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const STALE_AFTER_MS = 10 * 60_000;

function minutesAgo(iso: string, now: number): number {
  return Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
}

function fleetIcon(vehicle: string | null, stale: boolean): L.DivIcon {
  const label = vehicle?.trim() ? vehicle.trim().replace(/\s+/g, '').slice(-4).toUpperCase() : '🚗';
  return L.divIcon({
    className: '',
    html: `<div style="display:flex;align-items:center;justify-content:center;min-width:30px;height:30px;padding:0 4px;border-radius:9999px;background:#1d4ed8;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);color:#fff;font-size:9px;font-weight:700;line-height:1;letter-spacing:.02em;opacity:${stale ? 0.5 : 1}">${label}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

/** react-leaflet has no built-in heat layer — bridge leaflet.heat imperatively. */
function HeatLayer({ points }: { points: [number, number][] }) {
  const map = useMap();

  useEffect(() => {
    if (points.length === 0) return;
    const layer = L.heatLayer(points, { radius: 22, blur: 18, maxZoom: 15 });
    layer.addTo(map);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, points]);

  return null;
}

type LayerKey = 'bands' | 'incidents' | 'cameras' | 'fleet' | 'heatmap';

export default function TrafficLiveMap() {
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    bands: true,
    incidents: true,
    cameras: false,
    fleet: true,
    heatmap: false,
  });

  const { data, isLoading, isError, dataUpdatedAt } = useQuery<LivePayload>({
    queryKey: ['traffic-live-map'],
    queryFn: async () => {
      const res = await fetch('/api/traffic/live-map');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed');
      return json.data as LivePayload;
    },
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 55_000,
  });

  // Independent from the LTA query — one feed failing must not break the other.
  const { data: fleetData, dataUpdatedAt: fleetUpdatedAt } = useQuery<FleetPayload>({
    queryKey: ['fleet-locations'],
    queryFn: async () => {
      const res = await fetch('/api/traffic/fleet-locations');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed');
      return json.data as FleetPayload;
    },
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 55_000,
  });

  // Congested links drawn last (on top); smooth roads thin, jams thick.
  const sortedBands = useMemo(
    () => {
      // LTA DataMall repeats segments (same road + coords, e.g. one per
      // direction/lane) — dedupe on the composite the render keys use, else
      // React throws duplicate-key errors and may drop polylines.
      const seen = new Set<string>();
      return (data?.speedBands ?? [])
        .filter((b) => {
          const k = `${b.roadName}-${b.startLat}-${b.startLon}-${b.endLat}-${b.endLon}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .sort((a, b) => b.band - a.band);
    },
    [data?.speedBands],
  );

  // Precompute fleet markers (incl. their L.DivIcon) so icons aren't recreated
  // on every render — only when the fleet feed or its timestamp actually changes.
  const fleetMarkers = useMemo(
    () =>
      (fleetData?.live ?? []).map((f, i) => {
        const stale = fleetUpdatedAt - new Date(f.at).getTime() > STALE_AFTER_MS;
        return {
          key: `fleet-${f.userName}-${f.at}-${i}`,
          position: [f.lat, f.lon] as [number, number],
          icon: fleetIcon(f.vehicle, stale),
          userName: f.userName,
          vehicle: f.vehicle,
          jobId: f.jobId,
          ageMin: minutesAgo(f.at, fleetUpdatedAt),
        };
      }),
    [fleetData?.live, fleetUpdatedAt],
  );

  const toggle = useCallback((key: LayerKey) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  return (
    <div className="card overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-100 px-4 py-2.5">
        <p className="label-section text-neutral-500">Live Traffic · Singapore</p>
        <div className="ml-auto flex items-center gap-1.5">
          {([
            ['bands', 'Congestion'],
            ['incidents', `Incidents${data ? ` · ${data.incidents.length}` : ''}`],
            ['cameras', 'Cameras'],
            ['fleet', `Fleet${fleetData ? ` · ${fleetData.live.length}` : ''}`],
            ['heatmap', 'Heatmap'],
          ] as [LayerKey, string][]).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => toggle(key)}
              aria-pressed={layers[key]}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-colors ${
                layers[key]
                  ? 'bg-charcoal text-white'
                  : 'bg-neutral-100 text-neutral-500 hover:bg-neutral-200'
              }`}
            >
              {label}
            </button>
          ))}
          <span
            className={`ml-2 hidden text-3xs uppercase tracking-wider sm:inline ${
              isError
                ? 'text-[var(--color-danger)]'
                : data && data.datamallConfigured === false
                  ? 'text-[var(--color-warning)]'
                  : 'text-neutral-400'
            }`}
          >
            {isLoading
              ? 'Loading…'
              : isError
                ? 'Feed error'
                : data && data.datamallConfigured === false
                  ? 'Cameras only · set LTA_DATAMALL_KEY for congestion'
                  : `Updated ${new Date(dataUpdatedAt).toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' })}`}
          </span>
        </div>
      </div>

      <div className="relative h-[520px]">
        <MapContainer
          center={SG_CENTER}
          zoom={12}
          minZoom={10}
          className="h-full w-full"
          preferCanvas
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Traffic data © <a href="https://datamall.lta.gov.sg">LTA DataMall</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          {layers.bands && sortedBands.map((b) => (
            <Polyline
              key={`${b.roadName}-${b.startLat}-${b.startLon}-${b.endLat}-${b.endLon}`}
              positions={[[b.startLat, b.startLon], [b.endLat, b.endLon]]}
              pathOptions={BAND_PATH_OPTIONS[b.band] ?? FALLBACK_PATH_OPTIONS}
            />
          ))}

          {layers.incidents && (data?.incidents ?? []).map((inc, i) => (
            <Marker key={`inc-${inc.latitude}-${inc.longitude}-${inc.type}-${i}`} position={[inc.latitude, inc.longitude]} icon={incidentIcon(inc.type)}> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only feed refetched whole; two incidents can share spot+type, index disambiguates */}
              <Popup>
                <p className="text-xs font-bold">{inc.type}</p>
                <p className="text-xs">{inc.message}</p>
              </Popup>
            </Marker>
          ))}

          {layers.cameras && (data?.cameras ?? []).map((cam) => (
            <Marker key={`cam-${cam.id}`} position={[cam.latitude, cam.longitude]} icon={CAMERA_ICON}>
              <Popup maxWidth={340}>
                <p className="mb-1 text-xs font-bold">Camera {cam.id}</p>
                {/* eslint-disable-next-line @next/next/no-img-element -- live LTA camera snapshot */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- remote LTA camera snapshot URL; arbitrary host/size, next/image would need remote-patterns config for a live feed */}
                <img src={cam.imageUrl} alt={`Traffic camera ${cam.id}`} width={320} className="rounded" />
              </Popup>
            </Marker>
          ))}

          {layers.fleet && fleetMarkers.map((m) => (
            <Marker key={m.key} position={m.position} icon={m.icon}>
              <Popup>
                <p className="text-xs font-bold">{m.userName}</p>
                {m.vehicle && <p className="text-xs">{m.vehicle}</p>}
                {m.jobId && <p className="text-xs text-neutral-500">Job {m.jobId}</p>}
                <p className="text-xs text-neutral-400">{m.ageMin === 0 ? 'just now' : `${m.ageMin} min ago`}</p>
              </Popup>
            </Marker>
          ))}

          {layers.heatmap && <HeatLayer points={fleetData?.heat ?? []} />}

          {/* Legend */}
          <div className="leaflet-bottom leaflet-left">
            <div className="leaflet-control m-3 rounded-lg bg-white/95 px-3 py-2 shadow">
              <p className="mb-1 text-3xs font-bold uppercase tracking-wider text-neutral-500">Speed</p>
              <div className="flex items-center gap-1">
                {/* Sampled straight off the ramp so the legend can't drift from the map. */}
                {[1, 3, 5, 8].map((band) => (
                  <span key={band} className="h-1.5 w-6 rounded" style={{ background: BAND_COLORS[band] }} />
                ))}
              </div>
              <div className="flex justify-between text-[9px] text-neutral-400">
                <span>Jam</span>
                <span>Fast</span>
              </div>
            </div>
          </div>
        </MapContainer>

        {isLoading && (
          <div className="absolute inset-0 z-[1000] flex items-center justify-center bg-white/60">
            <p className="text-sm text-neutral-500">Loading live traffic…</p>
          </div>
        )}
      </div>

    </div>
  );
}
