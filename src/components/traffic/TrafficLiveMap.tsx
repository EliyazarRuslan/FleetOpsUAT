'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapContainer, TileLayer, Polyline, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/**
 * Live Singapore traffic map — LTA DataMall via /api/traffic/live-map.
 *  - Speed bands: road links colored by congestion (red→green)
 *  - Incidents: pulsing markers with the LTA message
 *  - Cameras: click for the live snapshot image
 */

interface Incident { type: string; latitude: number; longitude: number; message: string }
interface Camera { id: string; latitude: number; longitude: number; imageUrl: string }
interface SpeedBand { roadName: string; band: number; startLat: number; startLon: number; endLat: number; endLon: number }
interface LivePayload { incidents: Incident[]; cameras: Camera[]; speedBands: SpeedBand[]; fetchedAt: string }

const SG_CENTER: [number, number] = [1.3521, 103.8198];

// LTA SpeedBand 1 (0–9 km/h) → 8 (≥70 km/h)
const BAND_COLORS: Record<number, string> = {
  1: '#dc2626', 2: '#ef4444', 3: '#f59e0b', 4: '#fbbf24',
  5: '#a3e635', 6: '#4ade80', 7: '#22c55e', 8: '#16a34a',
};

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

type LayerKey = 'bands' | 'incidents' | 'cameras';

export default function TrafficLiveMap() {
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    bands: true,
    incidents: true,
    cameras: false,
  });

  const { data, isLoading, isError, dataUpdatedAt } = useQuery<LivePayload>({
    queryKey: ['traffic-live-map'],
    queryFn: async () => {
      const res = await fetch('/api/traffic/live-map');
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error ?? 'Failed');
      return json.data as LivePayload;
    },
    refetchInterval: 60_000,
    staleTime: 55_000,
  });

  // Congested links drawn last (on top); smooth roads thin, jams thick.
  const sortedBands = useMemo(
    () => (data?.speedBands ?? []).slice().sort((a, b) => b.band - a.band),
    [data?.speedBands],
  );

  const toggle = (key: LayerKey) =>
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <div className="card overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-100 px-4 py-2.5">
        <p className="label-section text-neutral-500">Live Traffic · Singapore</p>
        <div className="ml-auto flex items-center gap-1.5">
          {([
            ['bands', 'Congestion'],
            ['incidents', `Incidents${data ? ` · ${data.incidents.length}` : ''}`],
            ['cameras', 'Cameras'],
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
          <span className="ml-2 hidden text-[10px] uppercase tracking-wider text-neutral-400 sm:inline">
            {isLoading ? 'Loading…' : isError ? 'Feed error' : `Updated ${new Date(dataUpdatedAt).toLocaleTimeString('en-SG', { hour: '2-digit', minute: '2-digit' })}`}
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
            url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
          />

          {layers.bands && sortedBands.map((b, i) => (
            <Polyline
              key={i}
              positions={[[b.startLat, b.startLon], [b.endLat, b.endLon]]}
              pathOptions={{
                color: BAND_COLORS[b.band] ?? '#9ca3af',
                weight: b.band <= 2 ? 5 : b.band <= 4 ? 4 : 2.5,
                opacity: b.band <= 4 ? 0.9 : 0.55,
              }}
            />
          ))}

          {layers.incidents && (data?.incidents ?? []).map((inc, i) => (
            <Marker key={`inc-${i}`} position={[inc.latitude, inc.longitude]} icon={incidentIcon(inc.type)}>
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
                {/* eslint-disable-next-line @next/next/no-img-element -- live LTA camera snapshot */}
                <img src={cam.imageUrl} alt={`Traffic camera ${cam.id}`} width={320} className="rounded" />
              </Popup>
            </Marker>
          ))}

          {/* Legend */}
          <div className="leaflet-bottom leaflet-left">
            <div className="leaflet-control m-3 rounded-lg bg-white/95 px-3 py-2 shadow">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">Speed</p>
              <div className="flex items-center gap-1">
                <span className="h-1.5 w-6 rounded" style={{ background: '#dc2626' }} />
                <span className="h-1.5 w-6 rounded" style={{ background: '#f59e0b' }} />
                <span className="h-1.5 w-6 rounded" style={{ background: '#a3e635' }} />
                <span className="h-1.5 w-6 rounded" style={{ background: '#16a34a' }} />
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
