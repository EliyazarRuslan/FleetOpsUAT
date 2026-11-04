import sharp from 'sharp';
import { extensionForMime, isVideoMime } from '@/lib/mediaKind';

export class InvalidMediaError extends Error {}

/** Content checks precede ALL storage/DB effects. Images are fully decoded; JPEG/PNG/WebP are re-encoded to discard appended
 * markup and metadata. HEIF keeps its validated format for replay identity.
 * SVG is never accepted.
 * Videos retain their bytes but must have the declared container signature.
 */
export async function validateMobileUpload(buffer: Buffer, declaredMime: string) {
  const mime = declaredMime === 'image/jpg' ? 'image/jpeg' : declaredMime;
  if (isVideoMime(mime)) {
    const webm = buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    const brand = buffer.toString('ascii', 8, 12);
    const iso = buffer.length >= 16 && buffer.toString('ascii', 4, 8) === 'ftyp'
      && buffer.readUInt32BE(0) >= 16 && buffer.readUInt32BE(0) <= buffer.length;
    const matches = mime === 'video/webm' ? webm
      : mime === 'video/quicktime' ? iso && brand === 'qt  '
      : mime === 'video/3gpp' ? iso && /^3g[pge]/.test(brand)
      : iso && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)$/.test(brand);
    if (!matches) throw new InvalidMediaError('File content does not match its video type');
    return { buffer, mime, extension: extensionForMime(mime)! };
  }

  const jpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const png = buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const webp = buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  const heif = buffer.length >= 16 && buffer.toString('ascii', 4, 8) === 'ftyp'
    && /^(heic|heix|hevc|hevx|mif1|msf1)$/.test(buffer.toString('ascii', 8, 12));
  const matches = mime === 'image/jpeg' ? jpeg : mime === 'image/png' ? png
    : mime === 'image/webp' ? webp : (mime === 'image/heic' || mime === 'image/heif') && heif;
  if (!matches) throw new InvalidMediaError('File content does not match its image type');

  try {
    // Limit decoded pixels as well as the compressed byte cap at the route.
    const image = sharp(buffer, { limitInputPixels: 40_000_000, failOn: 'warning' });
    const metadata = await image.metadata();
    const expected = mime === 'image/jpeg' ? 'jpeg' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'heif';
    if (metadata.format !== expected) throw new InvalidMediaError('Image format mismatch');
    // Preserve existing HEIF URLs across offline replay/deployment. Decode
    // fully to verify the file, but do not change the stored extension.
    if (expected === 'heif') {
      await image.raw().toBuffer();
      return { buffer, mime, extension: extensionForMime(mime)! };
    }
    const outputFormat = expected;
    const clean = await image.rotate().toFormat(outputFormat).toBuffer();
    return { buffer: clean, mime: `image/${outputFormat}`, extension: outputFormat === 'jpeg' ? 'jpg' : outputFormat };
  } catch {
    throw new InvalidMediaError('Invalid, corrupt or unsupported image content');
  }
}
