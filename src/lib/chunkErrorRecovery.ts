const RELOAD_KEY = 'fleetops-chunk-reload';

/** True when a dynamic import failed because the deployed JS chunks changed. */
export function isChunkLoadError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /Failed to load chunk|Loading chunk \d+ failed|ChunkLoadError|dynamically imported module/i.test(
    msg,
  );
}

/**
 * Hard-reload once per tab session after a deploy invalidates cached bundles.
 * Uses a cache-busting query param so mobile browsers fetch a fresh document.
 */
export function reloadForStaleChunks(): boolean {
  if (typeof window === 'undefined') return false;
  if (sessionStorage.getItem(RELOAD_KEY)) return false;

  sessionStorage.setItem(RELOAD_KEY, '1');
  const url = new URL(window.location.href);
  url.searchParams.set('_v', Date.now().toString());
  window.location.replace(url.toString());
  return true;
}
