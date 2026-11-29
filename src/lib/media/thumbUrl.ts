/**
 * URL of a small WebP copy of an uploaded photo, for tiles and grids.
 *
 * `/uploads/a/b.jpg` → `/api/media/a/b.jpg?w=320`. It goes straight to the
 * media route (not `/uploads/...?w=`) because files on the server's disk are
 * served statically under /uploads and the static server ignores the query.
 * Opening the photo full size keeps using the original URL.
 *
 * Anything that is not an uploaded JPEG/PNG/WebP — local blob/data previews,
 * videos, PDFs, access-checked file routes — is returned unchanged.
 */
const UPLOAD_PREFIX = '/uploads/';
const RESIZABLE = /\.(jpe?g|png|webp)$/i;

export function thumbUrl(url: string, width: 160 | 320 | 640): string {
  if (!url.startsWith(UPLOAD_PREFIX)) return url;
  const [pathPart, query] = url.split('?', 2);
  if (!RESIZABLE.test(pathPart)) return url;
  const rest = pathPart.slice(UPLOAD_PREFIX.length);
  return `/api/media/${rest}?${query ? `${query}&` : ''}w=${width}`;
}
