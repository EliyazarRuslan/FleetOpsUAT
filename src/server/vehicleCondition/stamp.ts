// Server-side evidence stamp for condition photos (spec 2026-10-21 §6.7, §7).
// The stamped copy is EXIF-rotated, capped at STAMP_MAX_EDGE, stripped of all
// metadata (privacy: no EXIF GPS beyond what the band prints) and carries a
// bottom band: SGT time (SERVER clock) · GPS · plate · inspector. The original
// bytes are returned untouched so the evidentiary original can be kept too.
import sharp, { type Metadata } from 'sharp';
import { SG_TIME_ZONE } from '@/lib/sgTime';
import { stripControlChars } from '@/lib/text/sanitize';

export const STAMP_MAX_EDGE = 2560;
export const STAMP_JPEG_QUALITY = 82;
const BAND_RATIO = 0.06;
const BAND_MIN_PX = 48;
/** Average glyph advance of a sans font as a fraction of font size (truncation estimate). */
const CHAR_WIDTH_EM = 0.56;
const INPUT_PIXEL_LIMIT = 40_000_000;

export interface StampGps { lat: number; lng: number; accuracyM: number | null }
export interface StampMeta { at: Date; gps: StampGps | null; plate: string; inspector: string }
export interface StampResult {
  stamped: Buffer;
  original: Buffer;
  width: number;
  height: number;
  contentType: 'image/jpeg';
  /** The original's sniffed format, for its stored extension / content type. */
  originalExtension: string;
  originalContentType: string;
}

/** Not a decodable image on this server (415). */
export class UnsupportedImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedImageError';
  }
}

const ORIGINAL_FORMATS: Readonly<Record<string, { ext: string; mime: string }>> = {
  jpeg: { ext: 'jpg', mime: 'image/jpeg' },
  png: { ext: 'png', mime: 'image/png' },
  webp: { ext: 'webp', mime: 'image/webp' },
  heif: { ext: 'heic', mime: 'image/heic' },
};

/** Prebuilt sharp ships libheif with AVIF only (no HEVC decoder), so HEIC is usually unsupported. */
export function heicSupported(): boolean {
  return sharp.format.heif?.input?.fileSuffix?.includes('.heic') ?? false;
}

const STAMP_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: SG_TIME_ZONE, day: '2-digit', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** `20 Oct 2026 14:05 SGT` — always Singapore wall time. */
export function formatStampTime(at: Date): string {
  const p = Object.fromEntries(STAMP_TIME.formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month} ${p.year} ${p.hour}:${p.minute} SGT`;
}

function formatGps(gps: StampGps | null): string {
  if (!gps) return 'GPS unavailable';
  const acc = gps.accuracyM === null ? '' : ` ±${Math.round(gps.accuracyM)} m`;
  return `${gps.lat.toFixed(6)}, ${gps.lng.toFixed(6)}${acc}`;
}

const clean = (s: string): string => stripControlChars(s).replace(/\s+/g, ' ').trim();

/** The band's one line of text (unescaped, control chars stripped). */
export function buildStampText(meta: StampMeta): string {
  return [formatStampTime(meta.at), formatGps(meta.gps), clean(meta.plate) || '—', clean(meta.inspector) || '—']
    .join(' · ');
}

/** Escape for SVG text content / attribute values. */
export function escapeSvg(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c);
}

/** Truncate to `maxChars` code points, ending in an ellipsis when cut. */
export function truncateToFit(s: string, maxChars: number): string {
  const chars = Array.from(s);
  if (chars.length <= maxChars) return s;
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('').trimEnd()}…`;
}

export function bandHeightFor(height: number): number {
  return Math.min(height, Math.max(BAND_MIN_PX, Math.round(height * BAND_RATIO)));
}

/** SVG overlay: semi-opaque charcoal band with one line of white text. */
export function buildBandSvg(width: number, bandHeight: number, text: string): string {
  const fontSize = Math.max(10, Math.min(Math.round(bandHeight * 0.42), Math.round(width / 48)));
  const pad = Math.round(fontSize * 0.8);
  const maxChars = Math.max(4, Math.floor((width - 2 * pad) / (fontSize * CHAR_WIDTH_EM)));
  const line = escapeSvg(truncateToFit(text, maxChars));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${bandHeight}">`
    + `<rect width="100%" height="100%" fill="#1C1C1E" fill-opacity="0.72"/>`
    + `<text x="${pad}" y="${Math.round(bandHeight / 2)}" dominant-baseline="central" fill="#FFFFFF" `
    + `font-family="DejaVu Sans, Helvetica, Arial, sans-serif" font-size="${fontSize}">${line}</text></svg>`;
}

async function sniff(input: Buffer): Promise<{ ext: string; mime: string }> {
  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: INPUT_PIXEL_LIMIT }).metadata();
  } catch {
    throw new UnsupportedImageError('File is not a readable image');
  }
  const known = meta.format ? ORIGINAL_FORMATS[meta.format] : undefined;
  if (!known) throw new UnsupportedImageError(`Unsupported image format: ${meta.format ?? 'unknown'}`);
  if (meta.format === 'heif' && meta.compression === 'hevc' && !heicSupported()) {
    throw new UnsupportedImageError(
      'HEIC photos cannot be processed on this server — set the camera to JPEG ("Most Compatible") and retake',
    );
  }
  return meta.format === 'heif' && meta.compression === 'av1' ? { ext: 'avif', mime: 'image/avif' } : known;
}

/** EXIF-rotate + cap the long edge; flatten alpha so the JPEG never goes black. */
async function normalise(input: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  try {
    const { data, info } = await sharp(input, { limitInputPixels: INPUT_PIXEL_LIMIT, failOn: 'error' })
      .rotate()
      .resize({ width: STAMP_MAX_EDGE, height: STAMP_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#FFFFFF' })
      .png({ compressionLevel: 1 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    throw new UnsupportedImageError('Image could not be decoded');
  }
}

export async function stampConditionPhoto(input: Buffer, meta: StampMeta): Promise<StampResult> {
  // Sniff + decode in parallel; the sniff's error (e.g. the HEIC hint) wins when both fail.
  const [sniffed, decoded] = await Promise.allSettled([sniff(input), normalise(input)]);
  if (sniffed.status === 'rejected') throw sniffed.reason;
  if (decoded.status === 'rejected') throw decoded.reason;
  const original = sniffed.value;
  const base = decoded.value;
  const band = bandHeightFor(base.height);
  const svg = buildBandSvg(base.width, band, buildStampText(meta));
  // No keepMetadata()/withMetadata(): sharp writes the JPEG without EXIF/XMP/ICC.
  const stamped = await sharp(base.data)
    .composite([{ input: Buffer.from(svg), top: base.height - band, left: 0 }])
    .jpeg({ quality: STAMP_JPEG_QUALITY })
    .toBuffer();
  return {
    stamped,
    original: input,
    width: base.width,
    height: base.height,
    contentType: 'image/jpeg',
    originalExtension: original.ext,
    originalContentType: original.mime,
  };
}

/** Form-field GPS (`lat`, `lng`, `accuracyM` strings), or null when absent / out of range. */
export function parseFormGps(lat: unknown, lng: unknown, accuracyM: unknown): StampGps | null {
  const num = (v: unknown): number | null => {
    if (typeof v !== 'string' || v.trim() === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const la = num(lat);
  const ln = num(lng);
  if (la === null || ln === null || Math.abs(la) > 90 || Math.abs(ln) > 180) return null;
  const acc = num(accuracyM);
  return { lat: la, lng: ln, accuracyM: acc !== null && acc >= 0 && acc <= 100_000 ? acc : null };
}

export interface ConditionGps { status: string; lat: number | null; lng: number | null; accuracyM: number | null }

/** Photo's own GPS when valid, else the condition row's (status OK), else null. */
export function pickStampGps(fromForm: StampGps | null, fromCondition: ConditionGps | null): StampGps | null {
  if (fromForm) return fromForm;
  const c = fromCondition;
  if (!c || c.status !== 'OK' || c.lat === null || c.lng === null) return null;
  if (Math.abs(c.lat) > 90 || Math.abs(c.lng) > 180) return null;
  return { lat: c.lat, lng: c.lng, accuracyM: c.accuracyM };
}
