import { VIDEO_MAX_BYTES, VIDEO_MAX_PER_PICKER, VIDEO_MAX_SECONDS } from '@/lib/mediaKind';

const METADATA_TIMEOUT_MS = 8_000;

/**
 * Duration of a picked video, read from a detached <video> element's metadata.
 * Resolves null when the browser cannot decode the container (the server cap
 * on bytes still applies) or metadata does not arrive within the timeout.
 */
export function readVideoDuration(file: Blob): Promise<number | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file); // react-doctor-disable-line react-doctor/no-create-object-url-without-revoke -- revoked in finish() on every exit path (metadata, error, timeout)
    let settled = false;
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), METADATA_TIMEOUT_MS);
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => {
      const d = video.duration;
      finish(Number.isFinite(d) ? d : null);
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}

/** Pure pick-time validation; returns a user-facing error or null when the clip is acceptable. */
export function validateVideoPick(args: {
  sizeBytes: number;
  durationSec: number | null;
  existingVideos: number;
}): string | null {
  if (args.existingVideos >= VIDEO_MAX_PER_PICKER) {
    return `Up to ${VIDEO_MAX_PER_PICKER} videos per section.`;
  }
  if (args.sizeBytes > VIDEO_MAX_BYTES) {
    const mb = Math.round(VIDEO_MAX_BYTES / (1024 * 1024));
    return `Video is ${(args.sizeBytes / (1024 * 1024)).toFixed(0)}MB — limit is ${mb}MB. Record a shorter clip.`;
  }
  if (args.durationSec != null && args.durationSec > VIDEO_MAX_SECONDS + 0.5) {
    return `Video is ${Math.round(args.durationSec)}s — limit is ${VIDEO_MAX_SECONDS}s. Trim it or record a shorter clip.`;
  }
  return null;
}
