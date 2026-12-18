import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeScanPdf } from '../../../tests/fixtures/agreementSigning/makeScanPdf';
import { signingRow } from './testing/routeHarness';

const m = vi.hoisted(() => ({ getById: vi.fn(), loadUploadBytes: vi.fn() }));
vi.mock('@/lib/db', () => ({ getReadPool: async () => ({}) }));
vi.mock('./store', () => ({ getById: m.getById }));
vi.mock('@/server/vehicleVoucherForms/uploadBytes', () => ({ loadUploadBytes: m.loadUploadBytes }));

import { getPageImage, getSigningPages, loadSigningOriginal, resetPageImageCache } from './pageImages';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
async function stored(pages = 2) {
  const bytes = Buffer.from(await makeScanPdf({ pages }));
  m.loadUploadBytes.mockResolvedValue(bytes);
  m.getById.mockImplementation(async (_pool: unknown, id: string) =>
    signingRow({ id, originalSha256: sha(bytes), pageCount: pages }));
  return bytes;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetPageImageCache();
});

describe('pageImages', () => {
  it('serves each one-based page as an 800px JPEG and extracts the document once', async () => {
    await stored(2);
    const first = await getPageImage('sig1', 1);
    const second = await getPageImage('sig1', 2);
    expect((await sharp(first).metadata())).toMatchObject({ format: 'jpeg', width: 800 });
    expect((await sharp(second).metadata()).format).toBe('jpeg');
    expect(m.loadUploadBytes).toHaveBeenCalledTimes(1);
  });

  it('shares one extraction between concurrent requests', async () => {
    await stored(2);
    await Promise.all([getPageImage('sig1', 1), getPageImage('sig1', 2)]);
    expect(m.loadUploadBytes).toHaveBeenCalledTimes(1);
  });

  it('rejects pages outside the document', async () => {
    await stored(1);
    await expect(getPageImage('sig1', 2)).rejects.toThrow(RangeError);
    await expect(getPageImage('sig1', 0)).rejects.toThrow(RangeError);
  });

  it('refuses an original that no longer matches its hash', async () => {
    await stored(1);
    m.getById.mockResolvedValue(signingRow({ originalSha256: 'f'.repeat(64) }));
    await expect(loadSigningOriginal('sig1')).rejects.toThrow(/no longer matches/);
    await expect(getPageImage('sig1', 1)).rejects.toThrow(/no longer matches/);
  });

  it('refuses a missing original or signing', async () => {
    await stored(1);
    m.loadUploadBytes.mockResolvedValue(null);
    await expect(loadSigningOriginal('sig1')).rejects.toThrow(/could not be read/);
    m.getById.mockResolvedValue(null);
    await expect(loadSigningOriginal('sig1')).rejects.toThrow(/not found/);
  });

  it('keeps at most 50 page images', async () => {
    await stored(1);
    for (let i = 0; i < 51; i++) await getPageImage(`sig${i}`, 1);
    expect(m.loadUploadBytes).toHaveBeenCalledTimes(51);
    await getPageImage('sig50', 1);
    expect(m.loadUploadBytes).toHaveBeenCalledTimes(51);
    await getPageImage('sig0', 1);
    expect(m.loadUploadBytes).toHaveBeenCalledTimes(52);
  });

  it('reports page geometry for placement', async () => {
    await stored(2);
    expect(await getSigningPages('sig1')).toHaveLength(2);
  });
});
