/**
 * Pure logic for the Attachments tab: the SAS page-2 checklist slots in
 * order, each slot's files, and how each file renders (thumbnail, document
 * link or video link). Hrefs are same-origin API routes or https links only.
 */
import { ATTACHMENT_LABELS } from '@/lib/accidents/labels';
import { ATTACHMENT_KINDS, NRIC_DOCUMENT_KINDS, type AttachmentKind } from '@/lib/accidents/vocabulary';
import type { CaseAttachmentDto, StatementAttachmentDto } from '@/lib/accidents/web/types';
import { fileHref } from '../../../_lib/incidentApi';

export type FileView =
  | { kind: 'image'; href: string; name: string }
  | { kind: 'document'; href: string; name: string }
  /** An NRIC document (IC / DL, police report…): opened on click only, each open audited. */
  | { kind: 'nric'; href: string; name: string }
  /** An NRIC document the user may not open (no accidents:reveal-nric). */
  | { kind: 'restricted'; name: string }
  | { kind: 'link'; href: string; name: string }
  | { kind: 'missing'; name: string };

/** NRIC documents never become auto-loading thumbnails (each fetch is audited and rate-limited). */
function storedFileView(kind: AttachmentKind, href: string, name: string, contentType: string | null, canReveal: boolean): FileView {
  if (NRIC_DOCUMENT_KINDS.has(kind)) return canReveal ? { kind: 'nric', href, name } : { kind: 'restricted', name };
  return (contentType ?? '').startsWith('image/') ? { kind: 'image', href, name } : { kind: 'document', href, name };
}

export interface SlotFile {
  attachment: CaseAttachmentDto;
  view: FileView;
  /** From a statement (read-only here: it follows the statement's lock). */
  fromStatement: boolean;
}

export interface AttachmentSlot {
  kind: AttachmentKind;
  label: string;
  files: SlotFile[];
}

/** Only https links may become an href (no javascript:, data:, http:). */
export function safeHttpsUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && url.hostname ? url.href : null;
  } catch {
    return null;
  }
}

function fileName(a: CaseAttachmentDto): string {
  return a.fileName?.trim() || ATTACHMENT_LABELS[a.kind] || 'File';
}

export function fileView(caseId: string, a: CaseAttachmentDto, canReveal = false): FileView {
  if (a.kind === 'VIDEO_LINK' || (!a.hasFile && a.linkUrl)) {
    const href = safeHttpsUrl(a.linkUrl);
    return href ? { kind: 'link', href, name: href } : { kind: 'missing', name: 'Link not available' };
  }
  if (!a.hasFile) return { kind: 'missing', name: fileName(a) };
  return storedFileView(a.kind, fileHref.caseAttachment(caseId, a.id), fileName(a), a.contentType, canReveal);
}

/** Every checklist slot in SAS order, each with its files (oldest first). */
export function attachmentSlots(caseId: string, attachments: readonly CaseAttachmentDto[], canReveal = false): AttachmentSlot[] {
  return ATTACHMENT_KINDS.map((kind) => ({
    kind,
    label: ATTACHMENT_LABELS[kind],
    files: attachments
      .filter((a) => a.kind === kind)
      .toSorted((x, y) => x.createdAt.localeCompare(y.createdAt))
      .map((attachment) => ({ attachment, view: fileView(caseId, attachment, canReveal), fromStatement: attachment.reportId !== null })),
  }));
}

/** Error text for a video link, or null when it is a usable https URL. */
export function videoLinkError(value: string): string | null {
  if (!value.trim()) return 'Paste the video link';
  return safeHttpsUrl(value) ? null : 'Use a full https:// link';
}

const IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/heic,image/heif';

/** File picker filter: photos only for damage photos, photo or PDF for documents (the server's rule). */
export function acceptFor(kind: AttachmentKind): string {
  return kind === 'PHOTO' ? IMAGE_TYPES : `${IMAGE_TYPES},application/pdf`;
}

/** Multipart body for a case-level upload. */
export function uploadForm(kind: AttachmentKind, file: File): FormData {
  const form = new FormData();
  form.append('kind', kind);
  form.append('file', file);
  return form;
}

/** A statement's own file (sketch excluded) as a preview. */
export function statementFileView(caseId: string, reportId: string, a: StatementAttachmentDto, canReveal = false): FileView {
  if (a.kind === 'VIDEO_LINK' || a.linkUrl) {
    const href = safeHttpsUrl(a.linkUrl);
    return href ? { kind: 'link', href, name: href } : { kind: 'missing', name: 'Link not available' };
  }
  const name = a.fileName?.trim() || ATTACHMENT_LABELS[a.kind] || 'File';
  return storedFileView(a.kind, fileHref.statementFile(caseId, reportId, a.id), name, a.contentType, canReveal);
}
