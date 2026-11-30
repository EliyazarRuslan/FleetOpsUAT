import { describe, expect, it } from 'vitest';
import { labelVoucherJobPhotos, mergeVoucherPhotos, voucherPhotoKey } from './jobPhotos';

const EMPTY = { photoUrls: [], checklist: { front: [], back: [], obu: [], replacement: [] }, visitPhotos: [] };

describe('labelVoucherJobPhotos', () => {
  it("captions the customer's vehicle (visit photos, then untagged job photos), then the replacement", () => {
    expect(
      labelVoucherJobPhotos({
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
  it("prints untagged job photos as the customer's vehicle when no visit holds them", () => {
    const out = labelVoucherJobPhotos({
      ...EMPTY,
      photoUrls: ['/uploads/r1.jpg', '/uploads/c1.jpg'],
      checklist: { ...EMPTY.checklist, replacement: ['/uploads/r1.jpg'] },
    });
    expect(out).toEqual([
      { url: '/uploads/c1.jpg', caption: 'CUSTOMER VEHICLE 1' },
      { url: '/uploads/r1.jpg', caption: 'REPLACEMENT VEHICLE 1' },
    ]);
  });

  it("prints the customer's photos even when they never reached the job-level list", () => {
    const out = labelVoucherJobPhotos({ ...EMPTY, visitPhotos: ['/uploads/c1.jpg'] });
    expect(out).toEqual([{ url: '/uploads/c1.jpg', caption: 'CUSTOMER VEHICLE 1' }]);
  });

  it('keeps retired Front / Back / Dashboard slots, drops PDFs and unsafe urls', () => {
    const out = labelVoucherJobPhotos({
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
  it('changes when a photo is added, not when nothing changed', () => {
    const one = [{ url: '/uploads/a.jpg', caption: 'CUSTOMER VEHICLE 1' }];
    expect(voucherPhotoKey(one)).toBe(voucherPhotoKey([...one]));
    expect(voucherPhotoKey(one)).not.toBe(voucherPhotoKey([...one, { url: '/uploads/b.jpg', caption: 'CUSTOMER VEHICLE 2' }]));
    expect(voucherPhotoKey([])).toMatch(/^[0-9a-f]{64}$/);
  });
});
