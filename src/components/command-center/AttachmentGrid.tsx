'use client';

import type { PhotoCaption } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

interface AttachmentGridProps {
  urls: string[];
  /** Optional url → {scope, at} captions (from photoCaptionMap) — rendered
   *  under each thumbnail so the CCE sees which visit a photo belongs to. */
  captions?: Record<string, PhotoCaption>;
}

/** Only app-relative upload paths may render as href/src — anything else
 *  (javascript:, data:, external hosts) is a stored-XSS vector since these
 *  values originate from mobile-client POST bodies. */
const isSafeUploadUrl = (url: string): boolean => /^\/(api\/)?uploads\//.test(url);

function fmtStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-SG', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Singapore',
  });
}

/**
 * Thumbnail grid for runtime-uploaded job photo attachments (served from
 * /api/uploads). Each thumb opens the full image in a new tab; when captions
 * are provided the visit's scope + capture time render underneath. Renders a
 * muted "-" when there are no attachments, matching empty-field convention.
 */
export default function AttachmentGrid({ urls, captions }: AttachmentGridProps) {
  const safeUrls = urls.filter(isSafeUploadUrl);
  if (safeUrls.length === 0) {
    return <span className="text-xs text-neutral-300">-</span>;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {safeUrls.map((url, i) => {
        const cap = captions?.[url];
        return (
          <div key={url} className="w-16">
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="block size-16 overflow-hidden rounded-lg border border-neutral-200 hover:ring-2 hover:ring-[var(--color-primary)]"
              aria-label={`Open attachment ${i + 1} in new tab`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded photo served from /api/uploads; fixed-size thumbnail, next/image adds no value */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded photo thumbnail; fixed-size, no responsive srcset needed */}
              <img src={url} alt={`Attachment ${i + 1}`} className="size-full object-cover" loading="lazy" />
            </a>
            {cap?.scope && (
              <p className="mt-0.5 truncate text-[9px] font-medium leading-tight text-neutral-500" title={cap.scope}>
                {cap.scope}
              </p>
            )}
            {cap?.at && (
              <p className="truncate font-mono text-[9px] leading-tight text-neutral-400">
                {fmtStamp(cap.at)}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
