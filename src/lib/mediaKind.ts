/**
 * Shared image / video classification for runtime-uploaded attachments.
 * Used by the mobile picker (client), the upload route and the media servers
 * (server), and every gallery that has to decide between <img> and <video>.
 */

export const IMAGE_MIME_TO_EXT: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

export const VIDEO_MIME_TO_EXT: Readonly<Record<string, string>> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/3gpp': '3gp',
  'video/x-m4v': 'm4v',
};

const EXT_TO_MIME: Readonly<Record<string, string>> = Object.fromEntries([
  ...Object.entries(IMAGE_MIME_TO_EXT).map(([m, e]) => [e, m]),
  ['jpeg', 'image/jpeg'],
  ...Object.entries(VIDEO_MIME_TO_EXT).map(([m, e]) => [e, m]),
]);

export const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set(Object.values(VIDEO_MIME_TO_EXT));

/** Upload caps — the server enforces these; the picker mirrors them for early feedback. */
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 100 * 1024 * 1024;
export const VIDEO_MAX_SECONDS = 60;
export const VIDEO_MAX_PER_PICKER = 3;

export type MediaKind = 'image' | 'video';

export function isVideoMime(mime: string | null | undefined): boolean {
  return !!mime && mime.toLowerCase() in VIDEO_MIME_TO_EXT;
}

export function isImageMime(mime: string | null | undefined): boolean {
  return !!mime && mime.toLowerCase() in IMAGE_MIME_TO_EXT;
}

/** File extension (no dot, lowercased) of a URL or path, ignoring query/hash. */
export function extensionOf(urlOrPath: string): string {
  const clean = urlOrPath.split(/[?#]/)[0] ?? '';
  const dot = clean.lastIndexOf('.');
  const slash = clean.lastIndexOf('/');
  if (dot === -1 || dot < slash) return '';
  return clean.slice(dot + 1).toLowerCase();
}

/** True when a stored attachment URL points at a video by extension. */
export function isVideoUrl(url: string): boolean {
  return VIDEO_EXTENSIONS.has(extensionOf(url));
}

export function extensionForMime(mime: string): string | null {
  const m = mime.toLowerCase();
  return IMAGE_MIME_TO_EXT[m] ?? VIDEO_MIME_TO_EXT[m] ?? null;
}

export function mimeForExtension(ext: string): string | null {
  return EXT_TO_MIME[ext.replace(/^\./, '').toLowerCase()] ?? null;
}

/** Kind of a picked file from its mime, falling back to the filename extension
 *  (Android occasionally hands over `.mov`/`.mp4` files with an empty type). */
export function mediaKindOf(mime: string | null | undefined, fileName?: string | null): MediaKind {
  if (isVideoMime(mime)) return 'video';
  if (!mime && fileName && isVideoUrl(fileName)) return 'video';
  return 'image';
}

/** "1:05" / "0:42" for a duration badge. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
