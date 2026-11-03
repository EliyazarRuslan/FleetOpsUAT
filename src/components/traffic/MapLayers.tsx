'use client';

import { useEffect } from 'react';
import { Marker, Polyline, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet.heat';
import type { LayerKey } from './LayerToggles';
import type { FleetMarkerData } from './liveMapData';
import type { Camera, Incident, SpeedBand } from './useTrafficFeeds';
import { BAND_COLORS, BAND_PATH_OPTIONS, FALLBACK_PATH_OPTIONS } from './bandStyles';
import { HEAT_GRADIENT, heatGradientCss } from './heatStyles';
import { fmtTime } from '@/lib/format/date';
import { CAMERA_ICON, incidentIcon } from './mapIcons';
import { CspSpan } from '@/components/security/Csp';
import { fleetMarkerLabel, incidentMarkerLabel } from './markerLabels';

export interface FleetMarker extends FleetMarkerData {
  icon: L.DivIcon;
}

/** react-leaflet has no built-in heat layer — bridge leaflet.heat imperatively. */
function HeatLayer({ points }: { points: [number, number][] }) {
  const map = useMap();

  useEffect(() => {
    if (points.length === 0) return;
    const layer = L.heatLayer(points, { radius: 22, blur: 18, maxZoom: 15, gradient: HEAT_GRADIENT });
    layer.addTo(map);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, points]);

  return null;
}

/** Speed ramp — sampled straight off BAND_COLORS so the legend can't drift from the map. */
function SpeedKey() {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-neutral-600">Speed</p>
      <div className="flex items-center gap-1">
        {[1, 3, 5, 8].map((band) => (
          <CspSpan key={band} className="h-1.5 w-6 rounded" style={{ background: BAND_COLORS[band] }} />
        ))}
      </div>
      <div className="flex justify-between text-xs text-neutral-500">
        <span>Jam</span>
        <span>Fast</span>
      </div>
    </div>
  );
}

/** Heatmap ramp — the same stops the heat layer draws with. */
function HeatKey() {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-neutral-600">Field staff activity · last 7 days</p>
      <CspSpan className="block h-1.5 w-full min-w-36 rounded" style={{ background: heatGradientCss() }} aria-hidden />
      <div className="flex justify-between text-xs text-neutral-500">
        <span>Fewer pings</span>
        <span>More pings</span>
      </div>
    </div>
  );
}

/** Legend for the layers that are on (speed bands, heatmap); nothing when neither is. */
function MapLegend({ bands, heatmap }: { bands: boolean; heatmap: boolean }) {
  if (!bands && !heatmap) return null;
  return (
    <div className="leaflet-bottom leaflet-left">
      <div className="leaflet-control m-3 space-y-2 rounded-lg bg-white/95 px-3 py-2 shadow" role="group" aria-label="Map legend">
        {bands && <SpeedKey />}
        {heatmap && <HeatKey />}
      </div>
    </div>
  );
}

interface MapLayersProps {
  layers: Record<LayerKey, boolean>;
  sortedBands: SpeedBand[];
  incidents: Incident[];
  cameras: Camera[];
  fleetMarkers: FleetMarker[];
  heatPoints: [number, number][];
}

/** All map overlays — speed bands, incidents, cameras, fleet, heatmap — plus the legend. */
export function MapLayers({ layers, sortedBands, incidents, cameras, fleetMarkers, heatPoints }: MapLayersProps) {
  return (
    <>
      {layers.bands && sortedBands.map((b) => (
        <Polyline
          key={`${b.roadName}-${b.startLat}-${b.startLon}-${b.endLat}-${b.endLon}`}
          positions={[[b.startLat, b.startLon], [b.endLat, b.endLon]]}
          pathOptions={BAND_PATH_OPTIONS[b.band] ?? FALLBACK_PATH_OPTIONS}
        />
      ))}

      {layers.incidents && incidents.map((inc, i) => (
        <Marker key={`inc-${inc.latitude}-${inc.longitude}-${inc.type}-${i}`} position={[inc.latitude, inc.longitude]} icon={incidentIcon(inc.type)} title={incidentMarkerLabel(inc.type)}> {/* react-doctor-disable-line react-doctor/no-array-index-as-key -- read-only feed refetched whole; two incidents can share spot+type, index disambiguates */}
          <Popup>
            <p className="text-xs font-bold">{inc.type}</p>
            <p className="text-xs">{inc.message}</p>
          </Popup>
        </Marker>
      ))}

      {layers.cameras && cameras.map((cam) => (
        <Marker key={`cam-${cam.id}`} position={[cam.latitude, cam.longitude]} icon={CAMERA_ICON} title={`Traffic camera ${cam.id}`}>
          <Popup maxWidth={340}>
            <p className="mb-1 text-xs font-bold">Camera {cam.id}</p>
            {/* eslint-disable-next-line @next/next/no-img-element -- live LTA camera snapshot */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- remote LTA camera snapshot URL; arbitrary host/size, next/image would need remote-patterns config for a live feed */}
            <img src={cam.imageUrl} alt={`Traffic camera ${cam.id}`} width={320} className="rounded" />
          </Popup>
        </Marker>
      ))}

      {layers.fleet && fleetMarkers.map((m) => (
        <Marker key={m.key} position={m.position} icon={m.icon} title={fleetMarkerLabel(m).aria}>
          <Popup>
            <dl className="m-0 space-y-0.5 text-xs">
              <div>
                <dt className="inline text-neutral-400">CCR/SRT </dt>
                <dd className="inline m-0 font-bold text-charcoal">{m.userName || '—'}</dd>
              </div>
              <div>
                <dt className="inline text-neutral-400">Vehicle </dt>
                <dd className="inline m-0 whitespace-nowrap font-semibold tabular-nums text-charcoal">{m.vehicle || '—'}</dd>
              </div>
              <div>
                <dt className="inline text-neutral-400">Model </dt>
                <dd className="inline m-0 text-charcoal">{m.vehicleModel || '—'}</dd>
              </div>
              <div>
                <dt className="inline text-neutral-400">Job </dt>
                <dd className="inline m-0 tabular-nums text-charcoal">{m.jobNumber || '—'}</dd>
              </div>
              <p className="m-0 pt-0.5 tabular-nums text-neutral-500">
                Last seen {fmtTime(m.at)} · {m.ageMin === 0 ? 'just now' : `${m.ageMin} min ago`}
              </p>
            </dl>
          </Popup>
        </Marker>
      ))}

      {layers.heatmap && <HeatLayer points={heatPoints} />}

      <MapLegend bands={layers.bands} heatmap={layers.heatmap} />
    </>
  );
}
