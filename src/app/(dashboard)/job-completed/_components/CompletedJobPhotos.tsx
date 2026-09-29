'use client';

import { useQuery } from '@tanstack/react-query';
import AttachmentGrid from '@/components/command-center/AttachmentGrid';
import { photoIdFromUploadUrl } from '@/lib/detailingAttachments';
import type { PhotoCaption } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import type { JobAttachments } from './completedJobDetail.types';

interface WebAttachment {
  url: string;
  mimeType: string | null;
  uploadedBy: string | null;
  uploadedAt: string | null;
}

/**
 * Read-only photo / attachment grid for a completed job. Mobile captures are
 * captioned server-side (visit scope + capture time, checklist tags); web
 * uploads get their uploader + time from the attachments endpoint, fetched
 * only when the job actually has web-uploaded files. Tiles open full size in
 * a new tab. No add / remove controls — the job is closed.
 */
export default function CompletedJobPhotos({
  jobId,
  attachments,
}: {
  jobId: string;
  attachments: JobAttachments | undefined;
}) {
  const urls = attachments?.urls ?? [];
  const hasWebUploads = urls.some((u) => photoIdFromUploadUrl(u) !== null);

  const { data: webAttachments } = useQuery<WebAttachment[]>({
    queryKey: ['detailing-attachments', jobId],
    queryFn: async () => {
      const res = await fetch(`/api/detailing/${encodeURIComponent(jobId)}/attachments`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? 'Failed to load attachments');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed to load attachments');
      return json.data as WebAttachment[];
    },
    enabled: hasWebUploads,
    staleTime: 60_000,
  });

  if (urls.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-neutral-200 bg-neutral-50 px-4 py-5 text-center text-xs italic text-neutral-400">
        No photos captured for this job.
      </div>
    );
  }

  const captions: Record<string, PhotoCaption> = { ...attachments?.captions };
  for (const a of webAttachments ?? []) {
    captions[a.url] = { ...captions[a.url], scope: captions[a.url]?.scope ?? null, at: a.uploadedAt, by: a.uploadedBy, mimeType: a.mimeType };
  }

  return <AttachmentGrid urls={urls} captions={captions} />;
}
