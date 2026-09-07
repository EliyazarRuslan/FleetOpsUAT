'use client';

import { useCallback, useMemo, useState } from 'react';
import { MapContainer, TileLayer } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.heat';
import { useFleetLocations, useTrafficLiveFeed } from './useTrafficFeeds';
import { buildFleetMarkers, dedupeAndSortBands } from './liveMapData';
import { fleetIcon } from './mapIcons';
import { LayerToggles, type LayerKey } from './LayerToggles';
import { MapLayers, type FleetMarker } from './MapLayers';

/**
 * Live Singapore traffic map — LTA DataMall via /api/traffic/live-map.
 *  - Speed bands: road links colored by congestion (red→green)
 *  - Incidents: pulsing markers with the LTA message
 *  - Cameras: click for the live snapshot image
 *  - Fleet: live staff positions via /api/traffic/fleet-locations
 *  - Heatmap: 7-day ping cloud (leaflet.heat)
 */

const SG_CENTER: [number, number] = [1.3521, 103.8198];

export default function TrafficLiveMap() {
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    bands: true,
    incidents: true,
    cameras: false,
    fleet: true,
    heatmap: false,
  });

  const { data, isLoading, isError, dataUpdatedAt } = useTrafficLiveFeed();
  const { data: fleetData, dataUpdatedAt: fleetUpdatedAt } = useFleetLocations();

  const sortedBands = useMemo(() => dedupeAndSortBands(data?.speedBands ?? []), [data?.speedBands]);

  // Precompute fleet markers (incl. their L.DivIcon) so icons aren't recreated
  // on every render — only when the fleet feed or its timestamp actually changes.
  const fleetMarkers: FleetMarker[] = useMemo(
    () =>
      buildFleetMarkers(fleetData?.live ?? [], fleetUpdatedAt).map((m) => ({
        ...m,
        icon: fleetIcon(m.vehicle, m.stale),
      })),
    [fleetData?.live, fleetUpdatedAt],
  );

  const toggle = useCallback((key: LayerKey) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  return (
    <div className="card overflow-hidden p-0">
      <LayerToggles
        layers={layers}
        onToggle={toggle}
        incidentsCount={data?.incidents.length}
        fleetCount={fleetData?.live.length}
        isLoading={isLoading}
        isError={isError}
        datamallConfigured={data?.datamallConfigured}
        dataUpdatedAt={dataUpdatedAt}
      />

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

          <MapLayers
            layers={layers}
            sortedBands={sortedBands}
            incidents={data?.incidents ?? []}
            cameras={data?.cameras ?? []}
            fleetMarkers={fleetMarkers}
            heatPoints={fleetData?.heat ?? []}
          />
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
