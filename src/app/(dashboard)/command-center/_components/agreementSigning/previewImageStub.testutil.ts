/**
 * jsdom never lays out or loads images. Tests that need a loaded page preview
 * stub the three properties PlacementDialog measures (600 px wide here).
 */
export const PREVIEW_WIDTH_PX = 600;

export function stubLoadedImages(width = PREVIEW_WIDTH_PX): () => void {
  const proto = HTMLImageElement.prototype;
  const saved = (['complete', 'naturalWidth', 'clientWidth'] as const).map(k => [k, Object.getOwnPropertyDescriptor(proto, k)] as const);
  Object.defineProperty(proto, 'complete', { configurable: true, get: () => true });
  Object.defineProperty(proto, 'naturalWidth', { configurable: true, get: () => width });
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => width });
  return () => {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(proto, k, d);
      else delete (proto as unknown as Record<string, unknown>)[k];
    }
  };
}
