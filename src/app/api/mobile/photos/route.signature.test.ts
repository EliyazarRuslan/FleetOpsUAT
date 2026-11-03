import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// Security review M1: a signed signature PNG is never overwritten by the
// generic photo upload; an identical offline replay still converges.
const m = vi.hoisted(() => ({ user: vi.fn(), putUpload: vi.fn(), verdict: vi.fn() }));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.user }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: m.putUpload }));
vi.mock('@/server/customerClaims', () => ({ attachClaimPhotos: vi.fn() }));
vi.mock('@/server/vehicleReadings/store', () => ({ attachReadingPhoto: vi.fn() }));
vi.mock('@/server/db', () => ({ db: {} }));
// The 2-byte fixture is not a decodable image; magic-byte validation is
// covered in route.test.ts, so pass it through as a PNG here.
vi.mock('@/server/media/validateUpload', () => ({
  InvalidMediaError: class InvalidMediaError extends Error {},
  validateMobileUpload: vi.fn(async (buffer: Buffer) => ({ buffer, mime: 'image/png', extension: 'png' })),
}));
vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), sql: {} }));
vi.mock('@/server/vehicleVoucherForms/signatureIntegrity', () => ({
  SIGNATURE_IMMUTABLE_CODE: 'SIGNATURE_IMMUTABLE',
  signatureOverwriteVerdict: m.verdict,
}));

import { POST } from './route';

const URL_ = '/uploads/breakdown-photos/unlinked/mu-1/sig-1.png';
const upload = (fields: Record<string, string>) => {
  const form = new FormData();
  form.append('photo', new File([new Uint8Array([9, 9])], 's.png', { type: 'image/png' }));
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return new NextRequest('http://x/api/mobile/photos', { method: 'POST', body: form });
};

beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue({ id: 'mu-1' });
  m.putUpload.mockImplementation(async (a: { relativeKey: string }) => ({ appUrl: `/uploads/${a.relativeKey}` }));
});

describe('POST /api/mobile/photos — signed signature slots', () => {
  it('writes when the key is free, checking the exact deterministic url', async () => {
    m.verdict.mockResolvedValue('write');
    const res = await POST(upload({ clientPhotoId: 'sig-1' }));
    expect(res.status).toBe(201);
    expect(m.verdict).toHaveBeenCalledWith(URL_, expect.any(Buffer));
    expect(m.putUpload).toHaveBeenCalledTimes(1);
  });

  it('409 SIGNATURE_IMMUTABLE and no write when different bytes target a signed slot', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.verdict.mockResolvedValue('refuse');
    const res = await POST(upload({ clientPhotoId: 'sig-1' }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'SIGNATURE_IMMUTABLE' });
    expect(m.putUpload).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('replaying the same bytes succeeds with the same url and writes nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    m.verdict.mockResolvedValue('unchanged');
    const res = await POST(upload({ clientPhotoId: 'sig-1' }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: URL_ });
    expect(m.putUpload).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('random-name uploads (no clientPhotoId) never need the check', async () => {
    await POST(upload({}));
    expect(m.verdict).not.toHaveBeenCalled();
  });
});
