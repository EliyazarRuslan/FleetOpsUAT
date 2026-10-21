// Unstamped condition-photo originals (`<clientPhotoId>.orig.<ext>`) keep the
// phone's full EXIF (GPS, device). They are never served by the public media
// route — only through the staff-gated
// GET /api/vehicle-checks/photos/[photoId]/original.

const ORIGINAL_SEGMENT = /\.orig\.[a-z0-9]{1,8}$/i; // case-insensitive: disks may be too

/** True when any path segment names an original (`*.orig.<ext>`). */
export function isOriginalUploadPath(segments: readonly string[]): boolean {
  return segments.some((s) => ORIGINAL_SEGMENT.test(s));
}
