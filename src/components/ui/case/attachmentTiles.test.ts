import { describe, expect, it } from 'vitest';
import { attachmentTiles } from './attachmentTiles';

describe('attachmentTiles', () => {
  it('drops URLs outside the upload paths', () => {
    const { tiles } = attachmentTiles(['javascript:alert(1)', 'https://evil.test/a.jpg', '/uploads/a.jpg', '/api/uploads/b.jpg']);
    expect(tiles.map((t) => t.url)).toEqual(['/uploads/a.jpg', '/api/uploads/b.jpg']);
  });

  it('keeps PDFs out of the lightbox and indexes media in order', () => {
    const { tiles, media } = attachmentTiles(
      ['/uploads/a.jpg', '/uploads/doc.pdf', '/api/uploads/x', '/uploads/c.mp4'],
      { '/api/uploads/x': { scope: null, mimeType: 'application/pdf' } },
    );
    expect(media).toEqual(['/uploads/a.jpg', '/uploads/c.mp4']);
    expect(tiles.map((t) => [t.kind, t.mediaIndex])).toEqual([
      ['media', 0],
      ['pdf', null],
      ['pdf', null],
      ['media', 1],
    ]);
  });

  it('drops repeated URLs', () => {
    expect(attachmentTiles(['/uploads/a.jpg', '/uploads/a.jpg']).tiles).toHaveLength(1);
  });
});
