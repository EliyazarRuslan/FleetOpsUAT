import { describe, expect, it } from 'vitest';
import {
  extensionForMime,
  extensionOf,
  formatDuration,
  isVideoMime,
  isVideoUrl,
  mediaKindOf,
  mimeForExtension,
} from './mediaKind';

describe('mediaKind', () => {
  it('classifies video URLs by extension, ignoring query strings', () => {
    expect(isVideoUrl('/uploads/breakdown-photos/x/abc.mp4')).toBe(true);
    expect(isVideoUrl('/uploads/claim-photos/y/abc.MOV?v=2')).toBe(true);
    expect(isVideoUrl('/uploads/claim-photos/y/abc.jpg')).toBe(false);
    expect(isVideoUrl('/api/uploads/cmid123')).toBe(false);
    expect(isVideoUrl('/uploads/dir.mp4/photo.jpg')).toBe(false);
  });

  it('maps mimes and extensions both ways', () => {
    expect(extensionForMime('video/quicktime')).toBe('mov');
    expect(extensionForMime('image/heic')).toBe('heic');
    expect(extensionForMime('application/pdf')).toBeNull();
    expect(mimeForExtension('.MP4')).toBe('video/mp4');
    expect(mimeForExtension('jpeg')).toBe('image/jpeg');
    expect(mimeForExtension('exe')).toBeNull();
  });

  it('detects video mimes and falls back to the filename when the type is blank', () => {
    expect(isVideoMime('video/mp4')).toBe(true);
    expect(isVideoMime('image/png')).toBe(false);
    expect(mediaKindOf('', 'clip.mov')).toBe('video');
    expect(mediaKindOf('', 'photo.jpg')).toBe('image');
    expect(mediaKindOf('video/webm', null)).toBe('video');
  });

  it('extracts extensions and formats durations', () => {
    expect(extensionOf('/a/b/c.webm#t=1')).toBe('webm');
    expect(extensionOf('/a/b/c')).toBe('');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(4.6)).toBe('0:05');
  });
});
