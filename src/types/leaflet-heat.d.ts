// Type shim for leaflet.heat (no bundled types).
// The plugin patches the global `L` namespace with `heatLayer`.
import 'leaflet';

declare module 'leaflet' {
  type HeatLatLngTuple = [number, number] | [number, number, number];

  interface HeatLayerOptions {
    minOpacity?: number;
    maxZoom?: number;
    max?: number;
    radius?: number;
    blur?: number;
    gradient?: Record<number, string>;
  }

  class HeatLayer extends Layer {
    setLatLngs(latlngs: HeatLatLngTuple[]): this;
    addLatLng(latlng: HeatLatLngTuple): this;
    setOptions(options: HeatLayerOptions): this;
    redraw(): this;
  }

  function heatLayer(latlngs: HeatLatLngTuple[], options?: HeatLayerOptions): HeatLayer;
}

declare module 'leaflet.heat';
