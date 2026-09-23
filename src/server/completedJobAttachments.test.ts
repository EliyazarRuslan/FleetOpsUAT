import { describe, expect, it } from 'vitest';
import { buildCompletedJobAttachments } from './completedJobAttachments';

describe('buildCompletedJobAttachments', () => {
  it('returns nothing for a job with no attachment columns', () => {
    expect(
      buildCompletedJobAttachments({ photo_urls: null, checklist_photos: null, workshop_scopes: null }),
    ).toEqual({ urls: [], captions: {} });
  });

  it('unions job-level and per-visit photos, dedupes, keeps order', () => {
    const result = buildCompletedJobAttachments({
      photo_urls: JSON.stringify(['/uploads/a.jpg', '/api/uploads/web1']),
      checklist_photos: null,
      workshop_scopes: JSON.stringify([
        {
          workshop: 'GB',
          scope: 'Open & Close Rental',
          photos: ['/uploads/a.jpg', '/uploads/b.jpg'],
          photosAt: { '/uploads/b.jpg': '2026-09-22T05:16:00.000Z' },
          completedAt: '2026-09-22T05:20:00.000Z',
        },
      ]),
    });
    expect(result.urls).toEqual(['/uploads/a.jpg', '/api/uploads/web1', '/uploads/b.jpg']);
    expect(result.captions['/uploads/b.jpg']).toEqual({
      scope: 'Open & Close Rental',
      at: '2026-09-22T05:16:00.000Z',
    });
    // No photosAt stamp → falls back to the visit's completion time.
    expect(result.captions['/uploads/a.jpg']?.at).toBe('2026-09-22T05:20:00.000Z');
  });

  it('tags Vehicle Checklist photos over the visit caption', () => {
    const result = buildCompletedJobAttachments({
      photo_urls: JSON.stringify(['/uploads/front.jpg']),
      checklist_photos: JSON.stringify({ front: ['/uploads/front.jpg'], back: [], obu: [] }),
      workshop_scopes: null,
    });
    expect(result.urls).toEqual(['/uploads/front.jpg']);
    expect(result.captions['/uploads/front.jpg']?.scope).toMatch(/Checklist/);
  });

  it('drops URLs that are not app upload paths (stored-XSS guard)', () => {
    const result = buildCompletedJobAttachments({
      photo_urls: JSON.stringify(['javascript:alert(1)', 'https://evil.example/x.jpg', '/uploads/ok.jpg']),
      checklist_photos: null,
      workshop_scopes: null,
    });
    expect(result.urls).toEqual(['/uploads/ok.jpg']);
  });

  it('tolerates malformed JSON', () => {
    expect(
      buildCompletedJobAttachments({ photo_urls: '{bad', checklist_photos: 'nope', workshop_scopes: '[' }).urls,
    ).toEqual([]);
  });
});
