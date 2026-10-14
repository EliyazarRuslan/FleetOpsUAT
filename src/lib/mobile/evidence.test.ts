import { describe, expect, it } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';
import { countEvidence, evidenceTotal, isPhotoFor, photoCount, photosFor } from './evidence';

const NOW = 1_800_000_000_000;

const photo = (id: string, fields: Record<string, string>, over: Partial<QueuedItem> = {}): QueuedItem => ({
  id,
  url: '/api/mobile/photos',
  method: 'POST',
  kind: 'mobile-photo',
  createdAt: NOW - 1000,
  body: { blob: new Blob(['x']), fileName: 'photo.jpg', fields: { ...fields, clientPhotoId: id } },
  ...over,
});

describe('photosFor', () => {
  const items: QueuedItem[] = [
    photo('p1', { jobId: 'J1' }),
    photo('p2', { jobId: 'J2' }),
    photo('p3', { clientClaimId: 'C1' }),
    { id: 'r1', url: '/api/mobile/detailing-reports', method: 'POST', kind: 'detailing-report', createdAt: NOW, body: { jobId: 'J1' } },
  ];

  it('matches queued photos by the field they were uploaded with — never other kinds', () => {
    expect(photosFor(items, [{ field: 'jobId', value: 'J1' }]).map((i) => i.id)).toEqual(['p1']);
    expect(photosFor(items, [{ field: 'clientClaimId', value: 'C1' }]).map((i) => i.id)).toEqual(['p3']);
    expect(photosFor(items, [])).toEqual([]);
    expect(isPhotoFor(items[0], [{ field: 'jobId', value: '' }])).toBe(false);
  });
});

describe('countEvidence (per photo state)', () => {
  it('queued = on this phone, claimed = uploading, failed / refused / conflict = needs retry', () => {
    const counts = countEvidence(
      [
        photo('a', {}),
        photo('b', {}, { claimedUntil: NOW + 5000 }),
        photo('c', {}, { claimedUntil: NOW - 5000 }),
        photo('d', {}, { failed: true, lastStatus: 413 }),
        photo('e', {}, { failed: true, lastStatus: 409, conflictOn409: true }),
      ],
      NOW,
    );
    expect(counts).toEqual({ onPhone: 2, uploading: 1, needsRetry: 2 });
    expect(evidenceTotal(counts)).toBe(5);
  });

  it('pluralises', () => {
    expect(photoCount(1)).toBe('1 photo');
    expect(photoCount(3)).toBe('3 photos');
  });
});
