import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ findMany: vi.fn(), sources: vi.fn() }));
vi.mock('@/server/db', () => ({ db: { photo: { findMany: m.findMany } } }));
vi.mock('@/server/detailingPhotos', () => ({ getDetailingJobPhotoSources: m.sources }));
vi.mock('@/lib/db', () => ({ getReadPool: async () => ({}), sql: {} }));
vi.mock('@/server/vehicleReadings/store', () => ({ listReadings: async () => [] }));

import { voucherPhotosFor } from './issue';
import { labelVoucherJobPhotos, mergeVoucherPhotos, voucherPhotoKey } from './jobPhotos';

const EMPTY = { photoUrls: [], checklist: { front: [], back: [], obu: [], replacement: [] }, visitPhotos: [] };

beforeEach(() => vi.resetAllMocks());

describe('labelVoucherJobPhotos', () => {
  it('checks upload types once across groups before numbering photos', async () => {
    m.findMany.mockResolvedValue([
      { id: 'doc', mimeType: 'application/pdf' },
      { id: 'pic', mimeType: 'image/webp' },
      { id: 'text', mimeType: 'text/plain' },
      { id: 'front', mimeType: 'image/jpeg' },
    ]);
    const photos = await labelVoucherJobPhotos({
      photoUrls: ['/api/uploads/doc', '/api/uploads/pic'],
      visitPhotos: ['/api/uploads/doc', '/uploads/customer.jpg'],
      checklist: { ...EMPTY.checklist, replacement: ['/api/uploads/text', '/uploads/r.jpg'], front: ['/api/uploads/front'] },
    });
    expect(photos).toEqual([
      { url: '/uploads/customer.jpg', caption: 'CUSTOMER VEHICLE 1' },
      { url: '/api/uploads/pic', caption: 'CUSTOMER VEHICLE 2' },
      { url: '/uploads/r.jpg', caption: 'REPLACEMENT VEHICLE 1' },
      { url: '/api/uploads/front', caption: 'FRONT 1' },
    ]);
    expect(m.findMany).toHaveBeenCalledTimes(1);
    expect(m.findMany).toHaveBeenCalledWith({
      where: { id: { in: expect.arrayContaining(['doc', 'pic', 'text', 'front']) } },
      select: { id: true, mimeType: true },
    });
    expect(m.findMany.mock.calls[0][0].where.id.in).toHaveLength(4);
  });

  it('keeps static photos when upload metadata is unavailable', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      m.findMany.mockRejectedValueOnce(new Error('lookup failed'));
      expect(await labelVoucherJobPhotos({ ...EMPTY, photoUrls: ['/api/uploads/doc', '/uploads/c.jpg'] }))
        .toEqual([{ url: '/uploads/c.jpg', caption: 'CUSTOMER VEHICLE 1' }]);
      expect(error).toHaveBeenCalledWith(expect.stringContaining('[agreement-signing]'), expect.any(Error));
    } finally {
      error.mockRestore();
    }
  });

  it("captions the customer's vehicle (visit photos, then untagged job photos), then the replacement", async () => {
    m.findMany.mockResolvedValue([{ id: 'web1', mimeType: 'image/png' }]);
    expect(
      await labelVoucherJobPhotos({
        photoUrls: ['/uploads/r1.jpg', '/uploads/c1.jpg', '/api/uploads/web1', '/uploads/voucher-forms/7/x.pdf'],
        visitPhotos: ['/uploads/c1.jpg', '/uploads/c2.jpg'],
        checklist: { ...EMPTY.checklist, replacement: ['/uploads/r1.jpg'] },
      }),
    ).toEqual([
      { url: '/uploads/c1.jpg', caption: 'CUSTOMER VEHICLE 1' },
      { url: '/uploads/c2.jpg', caption: 'CUSTOMER VEHICLE 2' },
      { url: '/api/uploads/web1', caption: 'CUSTOMER VEHICLE 3' },
      { url: '/uploads/r1.jpg', caption: 'REPLACEMENT VEHICLE 1' },
    ]);
  });

  // Recovery job from the shared pool: no SRT on its visits, so the customer's
  // photos only reach photo_urls — they still print as the customer's vehicle.
  it("prints untagged job photos as the customer's vehicle when no visit holds them", async () => {
    const out = await labelVoucherJobPhotos({
      ...EMPTY,
      photoUrls: ['/uploads/r1.jpg', '/uploads/c1.jpg'],
      checklist: { ...EMPTY.checklist, replacement: ['/uploads/r1.jpg'] },
    });
    expect(out).toEqual([
      { url: '/uploads/c1.jpg', caption: 'CUSTOMER VEHICLE 1' },
      { url: '/uploads/r1.jpg', caption: 'REPLACEMENT VEHICLE 1' },
    ]);
  });

  it("prints the customer's photos even when they never reached the job-level list", async () => {
    const out = await labelVoucherJobPhotos({ ...EMPTY, visitPhotos: ['/uploads/c1.jpg'] });
    expect(m.findMany).not.toHaveBeenCalled();
    expect(out).toEqual([{ url: '/uploads/c1.jpg', caption: 'CUSTOMER VEHICLE 1' }]);
  });

  it('keeps retired Front / Back / Dashboard slots, drops PDFs and unsafe urls', async () => {
    const out = await labelVoucherJobPhotos({
      ...EMPTY,
      photoUrls: ['javascript:alert(1)', 'https://evil.test/a.jpg', '/uploads/doc.PDF'],
      checklist: { front: ['/uploads/f.jpg'], back: [], obu: ['/uploads/d.jpg'], replacement: [] },
    });
    expect(out).toEqual([
      { url: '/uploads/f.jpg', caption: 'FRONT 1' },
      { url: '/uploads/d.jpg', caption: 'DASHBOARD 1' },
    ]);
  });
});

describe('mergeVoucherPhotos', () => {
  it('puts the labelled photos first and prints a shared url once', () => {
    const dash = { url: '/uploads/dash.jpg', caption: 'REPLACEMENT VEHICLE DASHBOARD' };
    expect(
      mergeVoucherPhotos([dash], [
        { url: '/uploads/dash.jpg', caption: 'PHOTO 1' },
        { url: '/uploads/c1.jpg', caption: 'CUSTOMER VEHICLE 1' },
      ]),
    ).toEqual([dash, { url: '/uploads/c1.jpg', caption: 'CUSTOMER VEHICLE 1' }]);
  });
});

describe('voucherPhotoKey', () => {
  it('stays current when a PDF is added to the job before an existing photo', async () => {
    const photoUrls = ['/uploads/car.jpg'];
    m.sources.mockResolvedValueOnce({ ...EMPTY, photoUrls })
      .mockResolvedValueOnce({ ...EMPTY, photoUrls: ['/api/uploads/doc', ...photoUrls] });
    m.findMany.mockResolvedValue([{ id: 'doc', mimeType: 'application/pdf' }]);

    const before = await voucherPhotosFor('job-1');
    const after = await voucherPhotosFor('job-1');
    expect(before).toEqual([{ url: '/uploads/car.jpg', caption: 'CUSTOMER VEHICLE 1' }]);
    expect(voucherPhotoKey(after)).toBe(voucherPhotoKey(before));
    expect(m.findMany).toHaveBeenCalledTimes(1);
  });

  it('changes when a photo is added, not when nothing changed', () => {
    const one = [{ url: '/uploads/a.jpg', caption: 'CUSTOMER VEHICLE 1' }];
    expect(voucherPhotoKey(one)).toBe(voucherPhotoKey([...one]));
    expect(voucherPhotoKey(one)).not.toBe(voucherPhotoKey([...one, { url: '/uploads/b.jpg', caption: 'CUSTOMER VEHICLE 2' }]));
    expect(voucherPhotoKey([])).toMatch(/^[0-9a-f]{64}$/);
  });
});
