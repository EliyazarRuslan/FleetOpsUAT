import { beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { sha256Hex } from '@/server/vehicleVoucherForms/signatureIntegrity';

const put = vi.hoisted(() => vi.fn());
vi.mock('@/server/sharepoint/store', () => ({ putUpload: put }));

import { staffOwner, storeSignaturePng } from './files';

const png = () => sharp({ create: { width: 4, height: 2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();

beforeEach(() => {
  put.mockReset();
  put.mockImplementation(async (a: { relativeKey: string }) => ({ appUrl: `/uploads/${a.relativeKey}` }));
});

describe('storeSignaturePng', () => {
  it('stores a re-encoded PNG under the statement + staff owner, hashing the stored bytes', async () => {
    const out = await storeSignaturePng('cabc12345678', 7, await png(), 'SBA1234A');
    const args = put.mock.calls[0][0];
    expect(args.relativeKey).toMatch(/^accident-reports\/cabc12345678\/u7\/[0-9a-f-]{36}\.png$/);
    expect(args.mimeType).toBe('image/png');
    expect(out.url).toBe(`/uploads/${args.relativeKey}`);
    expect(out.sha256).toBe(sha256Hex(args.buffer));
  });

  it('refuses anything that is not a PNG, empty or oversized', async () => {
    await expect(storeSignaturePng('cabc12345678', 7, Buffer.from('GIF89a'), 'X')).rejects.toMatchObject({ code: 'INVALID' });
    await expect(storeSignaturePng('cabc12345678', 7, Buffer.alloc(0), 'X')).rejects.toMatchObject({ code: 'INVALID' });
    const big = Buffer.concat([(await png()).subarray(0, 8), Buffer.alloc(1024 * 1024)]);
    await expect(storeSignaturePng('cabc12345678', 7, big, 'X')).rejects.toMatchObject({ code: 'INVALID' });
    expect(put).not.toHaveBeenCalled();
  });

  it('staff owner segment never collides with a mobile cuid', () => {
    expect(staffOwner(42)).toBe('u42');
  });
});
