'use client';

interface AttachmentGridProps {
  urls: string[];
}

/** Only app-relative upload paths may render as href/src — anything else
 *  (javascript:, data:, external hosts) is a stored-XSS vector since these
 *  values originate from mobile-client POST bodies. */
const isSafeUploadUrl = (url: string): boolean => /^\/(api\/)?uploads\//.test(url);

/**
 * Thumbnail grid for runtime-uploaded job photo attachments (served from
 * /api/uploads). Each thumb opens the full image in a new tab. Renders a
 * muted "-" when there are no attachments, matching empty-field convention.
 */
export default function AttachmentGrid({ urls }: AttachmentGridProps) {
  const safeUrls = urls.filter(isSafeUploadUrl);
  if (safeUrls.length === 0) {
    return <span className="text-xs text-neutral-300">-</span>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {safeUrls.map((url, i) => (
        <a
          key={url}
          href={url}
          target="_blank"
          rel="noreferrer"
          className="block size-16 overflow-hidden rounded-lg border border-neutral-200 hover:ring-2 hover:ring-[var(--color-primary)]"
          aria-label={`Open attachment ${i + 1} in new tab`}
        >
          {/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded photo thumbnail; fixed-size, no responsive srcset needed */}
          {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded photo served from /api/uploads; fixed-size thumbnail, next/image adds no value */}
          <img src={url} alt={`Attachment ${i + 1}`} className="size-full object-cover" loading="lazy" />
        </a>
      ))}
    </div>
  );
}
