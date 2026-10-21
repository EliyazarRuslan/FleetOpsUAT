/**
 * Condition photos for the voucher PDF (security review L4/L5).
 *
 * Stamped photos are stored at up to 2560px; a print cell is a few hundred
 * points wide, so embedding them as-is bloats the PDF and — loaded all at
 * once — the process's memory. Each photo is re-encoded to a ≤1280px
 * long-edge JPEG (q75) before embedding, with at most four loads + decodes in
 * flight per render.
 */
import sharp from 'sharp';
import { mapWithConcurrency } from '@/lib/concurrency';
import type { VoucherImageLoader } from './pdf';

export const PDF_PHOTO_MAX_EDGE = 1280;
export const PDF_PHOTO_QUALITY = 75;
export const PDF_PHOTO_CONCURRENCY = 4;
/** Same ceiling as the stamping path — a stored photo is never larger. */
const INPUT_PIXEL_LIMIT = 40_000_000;

/** ≤1280px long-edge JPEG; the original bytes if they cannot be decoded (embed then decides). */
export async function scaleForPdf(bytes: Buffer): Promise<Buffer> {
  try {
    return await sharp(bytes, { limitInputPixels: INPUT_PIXEL_LIMIT })
      .rotate()
      .resize({ width: PDF_PHOTO_MAX_EDGE, height: PDF_PHOTO_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#FFFFFF' })
      .jpeg({ quality: PDF_PHOTO_QUALITY })
      .toBuffer();
  } catch (error) {
    console.error('[voucher-pdf] could not downscale a condition photo; embedding as stored:', error);
    return bytes;
  }
}

/** `[url, scaled bytes | null]` in input order; a failed or missing load is null. */
export function loadPdfPhotos(
  urls: readonly string[],
  loadImage: VoucherImageLoader,
): Promise<(readonly [string, Buffer | null])[]> {
  return mapWithConcurrency(urls, PDF_PHOTO_CONCURRENCY, async (url) => {
    const bytes = await loadImage(url).catch(() => null);
    return [url, bytes ? await scaleForPdf(bytes) : null] as const;
  });
}
