import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ putUpload: vi.fn(), stamp: vi.fn() }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: m.putUpload }));
vi.mock('@/server/vehicleCondition/stamp', async (orig) => ({
  ...(await orig<typeof import('@/server/vehicleCondition/stamp')>()),
  stampConditionPhoto: m.stamp,
}));

import { AccidentError } from '../errors';
import { storeAccidentFile, type StoreFileInput } from './files';

const base = (over: Partial<StoreFileInput>): StoreFileInput => ({
  reportId: 'cabc123456', ownerId: 'mu-1', clientFileId: '0f8fad5b-d9cb-469f-a165-70867728950e', kind: 'DOCUMENT',
  bytes: Buffer.alloc(0), mime: 'image/jpeg', plate: 'SBA1234A', inspector: 'Ahmad (CCR)', gps: null, ...over,
});
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof AccidentError ? e.code : e?.name));

let jpegWithExif: Buffer;
beforeEach(async () => {
  vi.clearAllMocks();
  m.putUpload.mockImplementation(async (a: { relativeKey: string }) => ({ appUrl: `/uploads/${a.relativeKey}` }));
  jpegWithExif = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
    .withExif({ IFD0: { Make: 'PhoneCo', ImageDescription: 'S1234567D' } }).jpeg().toBuffer();
});

describe('storeAccidentFile', () => {
  it('photos are stamped; stamped + original land at owner-scoped keys in the refused bucket', async () => {
    m.stamp.mockResolvedValue({ stamped: Buffer.from('s'), original: Buffer.from('o'), contentType: 'image/jpeg', originalExtension: 'jpg', originalContentType: 'image/jpeg' });
    const out = await storeAccidentFile(base({ kind: 'PHOTO', bytes: jpegWithExif }));
    expect(out.url).toBe('/uploads/accident-reports/cabc123456/mu-1/0f8fad5b-d9cb-469f-a165-70867728950e.jpg');
    const keys = m.putUpload.mock.calls.map((c) => c[0].relativeKey);
    expect(keys).toContain('accident-reports/cabc123456/mu-1/0f8fad5b-d9cb-469f-a165-70867728950e.orig.jpg');
    expect(m.stamp.mock.calls[0][1]).toMatchObject({ plate: 'SBA1234A', inspector: 'Ahmad (CCR)' });
  });

  it('document images are re-encoded without their metadata', async () => {
    await storeAccidentFile(base({ bytes: jpegWithExif }));
    const stored = m.putUpload.mock.calls[0][0].buffer as Buffer;
    expect(stored.includes(Buffer.from('S1234567D'))).toBe(false);
    expect((await sharp(stored).metadata()).exif).toBeUndefined();
  });

  it('PDFs must really be PDFs', async () => {
    const pdf = Buffer.from('%PDF-1.7\n...');
    expect((await storeAccidentFile(base({ mime: 'application/pdf', bytes: pdf }))).extension).toBe('pdf');
    expect(await code(storeAccidentFile(base({ mime: 'application/pdf', bytes: Buffer.from('<html>') })))).toBe('INVALID');
  });

  it('a drawn sketch stays PNG', async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 4, background: '#fff' } }).png().toBuffer();
    const out = await storeAccidentFile(base({ kind: 'SKETCH', mime: 'image/png', bytes: png }));
    expect(out).toMatchObject({ contentType: 'image/png', extension: 'png' });
  });

  it('sniffs the real format: only JPEG, PNG, WebP and HEIF are accepted, whatever the declared type', async () => {
    const gif = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } }).gif().toBuffer();
    const tiff = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } }).tiff().toBuffer();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"/></svg>');
    for (const bytes of [gif, tiff, svg]) {
      expect(await code(storeAccidentFile(base({ bytes, mime: 'image/jpeg' })))).toBe('UnsupportedImageError');
      expect(await code(storeAccidentFile(base({ kind: 'SKETCH', bytes, mime: 'image/png' })))).toBe('UnsupportedImageError');
      expect(await code(storeAccidentFile(base({ kind: 'PHOTO', bytes, mime: 'image/jpeg' })))).toBe('UnsupportedImageError');
    }
    expect(m.putUpload).not.toHaveBeenCalled();
    expect(m.stamp).not.toHaveBeenCalled();
  });

  it('a sketch is stored as PNG only when its bytes are PNG (the declared type is not trusted)', async () => {
    const out = await storeAccidentFile(base({ kind: 'SKETCH', mime: 'image/png', bytes: jpegWithExif }));
    expect(out).toMatchObject({ contentType: 'image/jpeg', extension: 'jpg' });
  });

  it('refuses empty, oversized and unreadable files', async () => {
    expect(await code(storeAccidentFile(base({ bytes: Buffer.alloc(0) })))).toBe('INVALID');
    expect(await code(storeAccidentFile(base({ bytes: Buffer.alloc(11 * 1024 * 1024) })))).toBe('INVALID');
    expect(await code(storeAccidentFile(base({ bytes: Buffer.from('not an image') })))).toBe('UnsupportedImageError');
  });
});
