import { beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { canThumbnail, clearThumbnailCache, parseThumbWidth, thumbnailFor } from './thumbnail';

async function jpeg(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .jpeg({ quality: 90 })
    .toBuffer();
}

beforeEach(() => clearThumbnailCache());

describe('parseThumbWidth', () => {
  it('accepts only the allowed widths', () => {
    expect(parseThumbWidth(new URLSearchParams('w=160'))).toBe(160);
    expect(parseThumbWidth(new URLSearchParams('w=320'))).toBe(320);
    expect(parseThumbWidth(new URLSearchParams('w=640'))).toBe(640);
  });

  it('ignores missing, odd or hostile values (no arbitrary resize work)', () => {
    expect(parseThumbWidth(new URLSearchParams(''))).toBeNull();
    expect(parseThumbWidth(new URLSearchParams('w=321'))).toBeNull();
    expect(parseThumbWidth(new URLSearchParams('w=99999'))).toBeNull();
    expect(parseThumbWidth(new URLSearchParams('w=abc'))).toBeNull();
  });
});

describe('canThumbnail', () => {
  it('raster photos only', () => {
    expect(canThumbnail('image/jpeg')).toBe(true);
    expect(canThumbnail('image/png')).toBe(true);
    expect(canThumbnail('image/webp')).toBe(true);
    expect(canThumbnail('image/gif')).toBe(false);
    expect(canThumbnail('image/svg+xml')).toBe(false);
    expect(canThumbnail('application/pdf')).toBe(false);
    expect(canThumbnail('video/mp4')).toBe(false);
  });
});

describe('thumbnailFor', () => {
  it('shrinks a phone photo to a small WebP that fits the width', async () => {
    const original = await jpeg(1600, 1200);
    const thumb = await thumbnailFor('/uploads/a/photo.jpg', original, 320);
    expect(thumb).not.toBeNull();
    const meta = await sharp(thumb!.buffer).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(320);
    expect(meta.height).toBe(240);
    expect(thumb!.contentType).toBe('image/webp');
    expect(thumb!.buffer.length).toBeLessThan(original.length);
  });

  it('never enlarges a photo smaller than the width', async () => {
    const thumb = await thumbnailFor('/uploads/a/small.jpg', await jpeg(200, 100), 640);
    const meta = await sharp(thumb!.buffer).metadata();
    expect(meta.width).toBe(200);
  });

  it('returns null for bytes it cannot decode, so the caller serves the original', async () => {
    expect(await thumbnailFor('/uploads/a/broken.jpg', Buffer.from('not an image'), 320)).toBeNull();
  });

  it('reuses the cached result for the same bytes and width', async () => {
    const original = await jpeg(800, 600);
    const first = await thumbnailFor('/uploads/a/same.jpg', original, 160);
    const second = await thumbnailFor('/uploads/a/same.jpg', Buffer.from(original), 160);
    expect(second?.buffer).toBe(first?.buffer);
  });

  it('resizes concurrent requests for the same tile once', async () => {
    const original = await jpeg(1200, 900);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => thumbnailFor('/uploads/a/grid.jpg', original, 320)),
    );
    for (const r of results) expect(r?.buffer).toBe(results[0]?.buffer);
  });

  it('finishes every request when more arrive than resize slots', async () => {
    const originals = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => jpeg(400 + n, 300)));
    const results = await Promise.all(originals.map((o, i) => thumbnailFor(`/uploads/a/${i}.jpg`, o, 160)));
    expect(results.every((r) => r !== null)).toBe(true);
  });

  it('a file rewritten at the same URL gets a fresh thumbnail', async () => {
    const first = await thumbnailFor('/uploads/a/replayed.jpg', await jpeg(800, 600), 160);
    const second = await thumbnailFor('/uploads/a/replayed.jpg', await jpeg(600, 800), 160);
    expect(second?.buffer).not.toBe(first?.buffer);
    expect((await sharp(second!.buffer).metadata()).height).toBe(160);
  });
});
