import { describe, it, expect } from 'vitest';
import { unionDetailingAttachmentUrls } from './detailingAttachments';

describe('unionDetailingAttachmentUrls', () => {
  it('unions photo_urls, visit photos, and checklist incl. replacement', () => {
    expect(
      unionDetailingAttachmentUrls({
        photoUrls: ['/uploads/a', '/uploads/b'],
        checklistPhotos: {
          front: ['/uploads/f'],
          back: [],
          obu: [],
          replacement: ['/uploads/r'],
        },
        visitPhotoLists: [['/uploads/b'], ['/uploads/v']],
      }),
    ).toEqual(['/uploads/a', '/uploads/b', '/uploads/v', '/uploads/f', '/uploads/r']);
  });

  it('drops non-app-relative URLs', () => {
    expect(
      unionDetailingAttachmentUrls({
        photoUrls: ['https://evil.example/x', '/api/uploads/ok'],
      }),
    ).toEqual(['/api/uploads/ok']);
  });
});
