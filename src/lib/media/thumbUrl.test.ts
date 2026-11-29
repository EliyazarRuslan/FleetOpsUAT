import { describe, expect, it } from 'vitest';
import { thumbUrl } from './thumbUrl';

describe('thumbUrl', () => {
  it('points an uploaded photo at the resizing media route', () => {
    expect(thumbUrl('/uploads/detailing/j1/a.jpg', 320)).toBe('/api/media/detailing/j1/a.jpg?w=320');
    expect(thumbUrl('/uploads/x/B.JPEG', 160)).toBe('/api/media/x/B.JPEG?w=160');
    expect(thumbUrl('/uploads/x/c.png', 640)).toBe('/api/media/x/c.png?w=640');
    expect(thumbUrl('/uploads/x/d.webp', 320)).toBe('/api/media/x/d.webp?w=320');
  });

  it('keeps an existing query string', () => {
    expect(thumbUrl('/uploads/x/a.jpg?v=2', 320)).toBe('/api/media/x/a.jpg?v=2&w=320');
  });

  it('leaves everything else untouched', () => {
    for (const url of [
      'blob:http://localhost/1234',
      'data:image/png;base64,AAAA',
      '/uploads/x/clip.mp4',
      '/uploads/x/doc.pdf',
      '/uploads/x/anim.gif',
      '/uploads/x/photo.heic',
      '/api/accidents/files/abc',
      'https://elsewhere.example/a.jpg',
      '',
    ]) {
      expect(thumbUrl(url, 320)).toBe(url);
    }
  });
});
