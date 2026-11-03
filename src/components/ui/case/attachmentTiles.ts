/** Caption under an attachment tile — same shape as the board's PhotoCaption. */
export interface AttachmentCaption {
  /** Visit scope or checklist tag the file belongs to. */
  scope?: string | null;
  /** Capture / upload time (ISO). */
  at?: string | null;
  /** Web uploader's name. */
  by?: string | null;
  /** Stored MIME type, when known — PDFs render as a document tile. */
  mimeType?: string | null;
}

export interface AttachmentTile {
  url: string;
  kind: 'media' | 'pdf';
  /** Position in the lightbox list; null for PDFs, which open in a new tab. */
  mediaIndex: number | null;
  caption?: AttachmentCaption;
}

/** Only app-stored upload paths may render as src/href — anything else
 *  (javascript:, data:, external hosts) is a stored-XSS vector. */
export const isSafeUploadUrl = (url: string): boolean => /^\/(api\/)?uploads\//.test(url);

const isPdf = (url: string, caption: AttachmentCaption | undefined): boolean =>
  caption?.mimeType === 'application/pdf' || /\.pdf$/i.test(url);

/** Safe, de-duplicated tiles plus the photo/video list the lightbox steps through. */
export function attachmentTiles(
  urls: readonly string[],
  captions: Readonly<Record<string, AttachmentCaption>> = {},
): { tiles: AttachmentTile[]; media: string[] } {
  const safe = [...new Set(urls)].filter(isSafeUploadUrl);
  const media = safe.filter((url) => !isPdf(url, captions[url]));
  const tiles = safe.map((url): AttachmentTile => {
    const caption = captions[url];
    const pdf = isPdf(url, caption);
    return { url, kind: pdf ? 'pdf' : 'media', mediaIndex: pdf ? null : media.indexOf(url), caption };
  });
  return { tiles, media };
}
