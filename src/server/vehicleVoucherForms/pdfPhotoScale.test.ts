import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { loadPdfPhotos, PDF_PHOTO_CONCURRENCY, PDF_PHOTO_MAX_EDGE, scaleForPdf } from './pdfPhotoScale';

const jpeg = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 180, b: 160 } } }).jpeg({ quality: 95 }).toBuffer();

describe('scaleForPdf (review L4)', () => {
  it('re-encodes a stamped 2560px photo to a ≤1280px long-edge JPEG', async () => {
    const out = await scaleForPdf(await jpeg(2560, 1920));
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe('jpeg');
    expect(Math.max(meta.width!, meta.height!)).toBe(PDF_PHOTO_MAX_EDGE);
    expect(PDF_PHOTO_MAX_EDGE).toBe(1280);
  });

  it('never enlarges a small photo', async () => {
    const meta = await sharp(await scaleForPdf(await jpeg(640, 480))).metadata();
    expect([meta.width, meta.height]).toEqual([640, 480]);
  });

  it('falls back to the original bytes when they cannot be decoded (logged)', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const junk = Buffer.from('not an image');
    expect(await scaleForPdf(junk)).toBe(junk);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('loadPdfPhotos', () => {
  it(`loads + scales at most ${4} photos at a time, keeps order, drops unloadable ones as null`, async () => {
    let active = 0;
    let peak = 0;
    const small = await jpeg(10, 10);
    const loader = async (url: string) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 2));
      active -= 1;
      if (url === 'u3') throw new Error('gone');
      return url === 'u5' ? null : small;
    };
    const urls = Array.from({ length: 10 }, (_, i) => `u${i}`);
    const out = await loadPdfPhotos(urls, loader);
    expect(PDF_PHOTO_CONCURRENCY).toBe(4);
    expect(peak).toBe(PDF_PHOTO_CONCURRENCY);
    expect(out.map(([u]) => u)).toEqual(urls);
    expect(out[3][1]).toBeNull();
    expect(out[5][1]).toBeNull();
    expect(out[0][1]).toBeInstanceOf(Buffer);
  });
});
