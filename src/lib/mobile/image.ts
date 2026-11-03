/**
 * Client-side image re-encoding for mobile photo capture.
 *
 * Every picked/captured image is decoded with `createImageBitmap` (EXIF
 * orientation applied), drawn to a canvas capped at a max long edge and
 * re-encoded as JPEG. That also converts HEIC/HEIF where the browser can
 * decode it natively (iOS Safari / WKWebView) — the server's sharp build has
 * no HEVC decoder, so a HEIC that reached it would be refused (415). Where
 * decoding fails (HEIC on most Android browsers, a corrupt file, no canvas)
 * the original file is returned unchanged and the server decides.
 *
 * The generic path leaves PNG and GIF untouched (screenshots / diagrams /
 * animations would lose transparency or frames as JPEG). The canvas is filled
 * white before drawing so any transparency never turns black. Vehicle-
 * condition photos convert every decodable image (PNG, GIF → first frame)
 * because the server stamps a JPEG.
 */

const MAX_EDGE_DEFAULT = 1600;
/** Kept as-is by the generic downsample (transparency / animation). */
const GENERIC_PASSTHROUGH = new Set(['image/png', 'image/gif']);
const QUALITY_DEFAULT = 0.8;

/** Vehicle-condition photos: the server stamps and caps at 2560 px itself. */
export const CONDITION_MAX_EDGE = 2560;
export const CONDITION_JPEG_QUALITY = 0.85;

async function reencodeJpeg(file: File, maxEdge: number, quality: number): Promise<Blob | null> {
  if (!file.type.startsWith('image/') && file.type !== '') return null;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    return await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), 'image/jpeg', quality));
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

/** Downsample to JPEG (default 1600 px, q 0.8); the file itself for PNG/GIF or when it cannot be decoded. */
export async function downsampleImage(
  file: File,
  maxEdge: number = MAX_EDGE_DEFAULT,
  quality: number = QUALITY_DEFAULT,
): Promise<Blob> {
  if (GENERIC_PASSTHROUGH.has(file.type)) return file;
  return (await reencodeJpeg(file, maxEdge, quality)) ?? file;
}

function jpegName(name: string): string {
  const base = (name || 'photo').replace(/\.[^./\\]*$/, '');
  return `${base || 'photo'}.jpg`;
}

/**
 * Normalise a vehicle-condition photo to a JPEG `File` (≤2560 px, q 0.85)
 * before it is uploaded or queued. Never throws: an undecodable file (e.g.
 * HEIC on Android) is returned as-is and the server answers 415 with a clear
 * "set the camera to JPEG" message. The upload's clientPhotoId is untouched —
 * this only changes the bytes.
 */
export async function normalizeConditionPhoto(file: File): Promise<File> {
  const blob = await reencodeJpeg(file, CONDITION_MAX_EDGE, CONDITION_JPEG_QUALITY);
  if (!blob) return file;
  return new File([blob], jpegName(file.name), { type: 'image/jpeg', lastModified: file.lastModified });
}
