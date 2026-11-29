'use client';

import { thumbUrl } from '@/lib/media/thumbUrl';
import { isVideoUrl } from '@/lib/mediaKind';

interface MediaProps {
  url: string;
  alt: string;
  className?: string;
}

/**
 * Thumbnail for a runtime-uploaded attachment: a muted, metadata-only
 * <video> (first frame + play badge) when the URL is a video, else an <img>.
 * Sized by the caller's className — pass the same object-cover classes you
 * would give the <img>. Uploaded photos load as a 320 px WebP (thumbUrl);
 * MediaFull keeps the original.
 */
export function MediaThumb({ url, alt, className = 'size-full object-cover' }: MediaProps) {
  if (isVideoUrl(url)) {
    return (
      <span className="relative block size-full">
        <video src={url} className={className} muted playsInline preload="metadata" aria-label={alt} />
        <span
          aria-hidden
          className="absolute inset-0 flex items-center justify-center bg-black/25 text-white"
        >
          <svg className="size-6 drop-shadow" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5v14l11-7z" />
          </svg>
        </span>
      </span>
    );
  }
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded attachment served from /uploads; next/image optimization does not apply */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded attachment from /uploads; next/image not applicable */}
      <img src={thumbUrl(url, 320)} alt={alt} className={className} loading="lazy" decoding="async" />
    </>
  );
}

/** Enlarged view: playable <video controls> for video URLs, <img> otherwise. */
export function MediaFull({ url, alt, className = 'max-h-[80dvh] w-auto max-w-full rounded-lg object-contain' }: MediaProps) {
  if (isVideoUrl(url)) {
    return <video src={url} className={className} controls playsInline preload="metadata" aria-label={alt} />;
  }
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded attachment served from /uploads; next/image optimization does not apply */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded attachment from /uploads; next/image not applicable */}
      <img src={url} alt={alt} className={className} />
    </>
  );
}
