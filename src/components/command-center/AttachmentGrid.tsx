'use client';

import type { ReactNode } from 'react';
import type { PhotoCaption } from '@/app/(dashboard)/command-center/_lib/workshopScopes';

interface AttachmentGridProps {
  urls: string[];
  /** Optional url → caption map (from photoCaptionMap, plus web-upload
   *  metadata) — rendered under each thumbnail so the CCE sees which visit a
   *  photo belongs to, or who uploaded it from the web. */
  captions?: Record<string, PhotoCaption>;
  /** Rendered as the last cell of the grid — the add-attachment tile. When
   *  present the grid stays visible even with no attachments yet. */
  trailing?: ReactNode;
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

/** PDFs have no thumbnail — they render as a document tile instead. */
function isPdf(url: string, cap: PhotoCaption | undefined): boolean {
  return cap?.mimeType === 'application/pdf' || /\.pdf$/i.test(url);
}

/**
 * Thumbnail grid for runtime-uploaded job attachments (served from
 * /api/uploads). Each tile opens the file in a new tab; when captions are
 * provided the visit's scope + capture time — or the web uploader's name +
 * upload time — render underneath. Renders a muted "-" when there is nothing
 * to show and no `trailing` tile, matching empty-field convention.
 */
export default function AttachmentGrid({ urls, captions, trailing }: AttachmentGridProps) {
  const safeUrls = urls.filter(isSafeUploadUrl);
  if (safeUrls.length === 0 && !trailing) {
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
              {isPdf(url, cap) ? (
                <span className="flex size-full flex-col items-center justify-center gap-1 bg-[var(--color-muted-bg)] text-neutral-500">
                  <svg className="size-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5A3.375 3.375 0 0010.125 2.25H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                  </svg>
                  <span className="text-[9px] font-semibold uppercase tracking-label">PDF</span>
                </span>
              ) : (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- runtime-uploaded photo served from /api/uploads; fixed-size thumbnail, next/image adds no value */}{/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- runtime-uploaded photo thumbnail; fixed-size, no responsive srcset needed */}
                  <img src={url} alt={`Attachment ${i + 1}`} className="size-full object-cover" loading="lazy" />
                </>
              )}
            </a>
            {cap?.scope && (
              <p className="mt-0.5 truncate text-[9px] font-medium leading-tight text-neutral-500" title={cap.scope}>
                {cap.scope}
              </p>
            )}
            {cap?.by && (
              <p className="mt-0.5 truncate text-[9px] font-medium leading-tight text-neutral-500" title={`Uploaded by ${cap.by}`}>
                Uploaded by {cap.by}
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
      {trailing}
    </div>
  );
}
