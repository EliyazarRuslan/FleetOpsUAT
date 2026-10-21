import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  bandHeightFor, buildBandSvg, buildStampText, escapeSvg, formatStampTime, heicSupported, parseFormGps,
  pickStampGps, stampConditionPhoto, STAMP_MAX_EDGE, truncateToFit, UnsupportedImageError,
} from './stamp';

const AT = new Date('2026-10-20T06:05:00Z'); // 14:05 SGT
const META = { at: AT, gps: { lat: 1.3521, lng: 103.8198, accuracyM: 12 }, plate: 'SNB4821K', inspector: 'Ahmad Tan (CCR)' };

/** Light grey JPEG with EXIF (incl. orientation 6 = rotate 90° CW). */
async function fixture(width: number, height: number, orientation = 1): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 230, g: 230, b: 230 } } })
    .jpeg({ quality: 90 })
    .withExif({ IFD0: { Make: 'TestCam', Model: 'X1' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '1/1 21/1 0/1' } })
    .withMetadata({ orientation })
    .toBuffer();
}

async function meanOfRow(buf: Buffer, top: number, height: number): Promise<number> {
  const meta = await sharp(buf).metadata();
  const { data } = await sharp(buf).extract({ left: 0, top, width: meta.width!, height }).greyscale().raw()
    .toBuffer({ resolveWithObject: true });
  return data.reduce((a, b) => a + b, 0) / data.length;
}

describe('stampConditionPhoto', () => {
  it('composites a dark band at the bottom, leaves the top untouched', async () => {
    const input = await fixture(800, 600);
    const out = await stampConditionPhoto(input, META);
    expect(out.contentType).toBe('image/jpeg');
    expect([out.width, out.height]).toEqual([800, 600]);
    const band = bandHeightFor(600);
    expect(band).toBe(48);
    const top = await meanOfRow(out.stamped, 0, 10);
    const bottom = await meanOfRow(out.stamped, 600 - band + 2, 6);
    expect(top).toBeGreaterThan(200);
    expect(bottom).toBeLessThan(120);
  });

  it('caps the long edge at 2560 without enlarging small images', async () => {
    const big = await stampConditionPhoto(await fixture(3200, 1600), META);
    expect(Math.max(big.width, big.height)).toBeLessThanOrEqual(STAMP_MAX_EDGE);
    expect(big.width).toBe(2560);
    const small = await stampConditionPhoto(await fixture(320, 240), META);
    expect([small.width, small.height]).toEqual([320, 240]);
  });

  it('applies EXIF orientation', async () => {
    const out = await stampConditionPhoto(await fixture(400, 200, 6), META);
    expect([out.width, out.height]).toEqual([200, 400]);
  });

  it('strips EXIF on the stamped copy but keeps the original bytes untouched', async () => {
    const input = await fixture(400, 300);
    const copy = Buffer.from(input);
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const out = await stampConditionPhoto(input, META);
    const stampedMeta = await sharp(out.stamped).metadata();
    expect(stampedMeta.exif).toBeUndefined();
    expect(stampedMeta.orientation).toBeUndefined();
    expect(out.original.equals(copy)).toBe(true);
    expect(out.originalExtension).toBe('jpg');
  });

  it('stamps PNG input (alpha flattened) and reports its original format', async () => {
    const png = await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .png().toBuffer();
    const out = await stampConditionPhoto(png, META);
    expect(out.originalExtension).toBe('png');
    expect(await meanOfRow(out.stamped, 0, 4)).toBeGreaterThan(240);
  });

  it('rejects non-images with UnsupportedImageError', async () => {
    await expect(stampConditionPhoto(Buffer.from('not an image at all'), META)).rejects.toBeInstanceOf(UnsupportedImageError);
  });

  it('reports HEIC (HEVC) support of this sharp build as a boolean', () => {
    expect(typeof heicSupported()).toBe('boolean');
  });
});

describe('stamp text', () => {
  it('formats SGT time, GPS, plate and inspector', () => {
    expect(formatStampTime(AT)).toBe('20 Oct 2026 14:05 SGT');
    expect(buildStampText(META)).toBe('20 Oct 2026 14:05 SGT · 1.352100, 103.819800 ±12 m · SNB4821K · Ahmad Tan (CCR)');
  });

  it('says GPS unavailable and omits a missing accuracy', () => {
    expect(buildStampText({ ...META, gps: null })).toContain(' · GPS unavailable · ');
    expect(buildStampText({ ...META, gps: { lat: 1, lng: 2, accuracyM: null } })).toContain('1.000000, 2.000000 · ');
  });

  it('strips control characters', () => {
    expect(buildStampText({ ...META, inspector: 'Ah\u0000mad\n\u0007Tan' })).toMatch(/· Ah mad Tan$/);
  });

  it('escapes SVG metacharacters in the overlay', () => {
    expect(escapeSvg(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&apos;');
    const svg = buildBandSvg(2000, 60, 'Tom & <script>"\'');
    expect(svg).toContain('Tom &amp; &lt;script&gt;&quot;&apos;');
    expect(svg).not.toContain('<script>');
  });

  it('truncates with an ellipsis to fit narrow images', () => {
    expect(truncateToFit('abcdef', 10)).toBe('abcdef');
    expect(truncateToFit('abcdef', 4)).toBe('abc…');
    const svg = buildBandSvg(200, 48, buildStampText(META));
    expect(svg).toContain('…');
  });
});

describe('GPS selection', () => {
  const cond = { status: 'OK', lat: 1.3, lng: 103.8, accuracyM: 30 };

  it('prefers valid photo form fields', () => {
    const form = parseFormGps('1.35', '103.81', '9');
    expect(pickStampGps(form, cond)).toEqual({ lat: 1.35, lng: 103.81, accuracyM: 9 });
  });

  it('ignores out-of-range or partial form GPS, falling back to the condition row', () => {
    expect(parseFormGps('91', '103', '5')).toBeNull();
    expect(parseFormGps('1.3', '', '5')).toBeNull();
    expect(parseFormGps('abc', '103', null)).toBeNull();
    expect(pickStampGps(parseFormGps('1', '181', null), cond)).toEqual({ lat: 1.3, lng: 103.8, accuracyM: 30 });
  });

  it('drops an out-of-range accuracy but keeps the fix', () => {
    expect(parseFormGps('1', '2', '-4')).toEqual({ lat: 1, lng: 2, accuracyM: null });
  });

  it('is null when neither source has a fix', () => {
    expect(pickStampGps(null, { status: 'DENIED', lat: null, lng: null, accuracyM: null })).toBeNull();
    expect(pickStampGps(null, { status: 'OK', lat: null, lng: 2, accuracyM: null })).toBeNull();
    expect(pickStampGps(null, null)).toBeNull();
  });
});
