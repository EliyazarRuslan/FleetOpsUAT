import { createHash } from 'node:crypto';
import sharp from 'sharp';

/**
 * Small WebP copies of uploaded photos for tiles and grids.
 *
 * Phones upload photos at 1600–2560 px; a 64–160 px tile does not need that.
 * `/api/media/...?w=320` returns a resized WebP instead (typically 15–30 KB
 * against 300 KB–1 MB), which matters most on phones over the mobile link.
 *
 * Only a fixed set of widths is honoured so nobody can make the server do
 * arbitrary resize work. Results are kept in a small in-process cache keyed
 * by the original's content hash, so a rewritten file never shows a stale copy.
 */
export const THUMB_WIDTHS = [160, 320, 640] as const;
export type ThumbWidth = (typeof THUMB_WIDTHS)[number];

const WEBP_QUALITY = 72;
/** Reject decompression bombs; 50 MP is well above any phone photo. */
const MAX_INPUT_PIXELS = 50_000_000;
/** Total bytes of thumbnails kept in memory (oldest dropped first). */
const CACHE_MAX_BYTES = 48 * 1024 * 1024;

const THUMBABLE = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

export function parseThumbWidth(params: URLSearchParams): ThumbWidth | null {
  const raw = Number(params.get('w'));
  return (THUMB_WIDTHS as readonly number[]).includes(raw) ? (raw as ThumbWidth) : null;
}

/** Raster photos only — GIF (animation), SVG, PDF and video pass through untouched. */
export function canThumbnail(contentType: string): boolean {
  return THUMBABLE.has(contentType.toLowerCase());
}

export interface Thumbnail {
  buffer: Buffer;
  contentType: 'image/webp';
}

const MAX_CONCURRENT_RESIZES = 2;

const cache = new Map<string, Thumbnail>();
let cacheBytes = 0;
const inFlight = new Map<string, Promise<Thumbnail | null>>();
let activeResizes = 0;
const waiting: Array<() => void> = [];

function remember(key: string, thumb: Thumbnail): void {
  cache.set(key, thumb);
  cacheBytes += thumb.buffer.length;
  for (const [oldKey, old] of cache) {
    if (cacheBytes <= CACHE_MAX_BYTES) break;
    cache.delete(oldKey);
    cacheBytes -= old.buffer.length;
  }
}

export function clearThumbnailCache(): void {
  cache.clear();
  cacheBytes = 0;
}

/**
 * Resize `original` to fit `width` × `width` (never enlarging), honouring EXIF
 * orientation. Returns null when the bytes cannot be decoded (e.g. HEIC on a
 * build without HEVC) — the caller then serves the original.
 */
export async function thumbnailFor(appUrl: string, original: Buffer, width: ThumbWidth): Promise<Thumbnail | null> {
  // Keyed by content, not URL: a replayed upload can rewrite the same path.
  const key = `${width}|${createHash('sha1').update(original).digest('base64url')}`;
  const hit = cache.get(key);
  if (hit) {
    // Refresh recency: re-insert at the end of the Map's order.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  // A grid asks for the same tile several times at once — resize it once.
  const pending = inFlight.get(key);
  if (pending) return pending;
  const work = withResizeSlot(() => resize(appUrl, original, width)).then((thumb) => {
    if (thumb) remember(key, thumb);
    return thumb;
  });
  inFlight.set(key, work);
  try {
    return await work;
  } finally {
    inFlight.delete(key);
  }
}

async function resize(appUrl: string, original: Buffer, width: ThumbWidth): Promise<Thumbnail | null> {
  try {
    const buffer = await sharp(original, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
    return { buffer, contentType: 'image/webp' };
  } catch (err) {
    console.error(`[media/thumbnail] could not resize ${appUrl}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * At most MAX_CONCURRENT_RESIZES decodes run at once; the rest queue. The
 * media route is reachable without a session, so a burst of requests for
 * large originals must not take every CPU core and libuv thread.
 */
async function withResizeSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeResizes >= MAX_CONCURRENT_RESIZES) {
    await new Promise<void>((release) => waiting.push(release));
  }
  activeResizes += 1;
  try {
    return await task();
  } finally {
    activeResizes -= 1;
    waiting.shift()?.();
  }
}
