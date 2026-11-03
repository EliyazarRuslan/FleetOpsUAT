/**
 * Evidence (photo) state read from the offline queue. Pure — callers pass the
 * snapshot they already hold (`useOfflineQueue().items`). Wording lives in
 * `statusLanguage.ts`; this module only counts.
 *
 * A queued photo is matched to its record by the form field it was uploaded
 * with (`jobId`, `clientClaimId`, `clientReportId`, `reportId`) — the same
 * fields `photoUpload.ts` already sends, so nothing new is stored.
 */
import type { QueuedItem } from '@/lib/offline/queue';
import { resolveEvidenceState, type EvidenceState } from './statusLanguage';

export const PHOTO_KIND = 'mobile-photo';

export type EvidenceField = 'jobId' | 'clientClaimId' | 'clientReportId' | 'reportId';

export interface EvidenceMatch {
  field: EvidenceField;
  value: string;
}

export interface EvidenceCounts {
  onPhone: number;
  uploading: number;
  needsRetry: number;
}

export const NO_EVIDENCE: EvidenceCounts = Object.freeze({ onPhone: 0, uploading: 0, needsRetry: 0 });

function photoFields(item: QueuedItem): Record<string, unknown> {
  const body = (item.body ?? {}) as { fields?: unknown };
  const fields = body.fields;
  return fields && typeof fields === 'object' ? (fields as Record<string, unknown>) : {};
}

/** True for a queued photo upload carrying any of the given field values. */
export function isPhotoFor(item: QueuedItem, matches: readonly EvidenceMatch[]): boolean {
  if (item.kind !== PHOTO_KIND) return false;
  const fields = photoFields(item);
  return matches.some((m) => m.value !== '' && fields[m.field] === m.value);
}

/** Queued photos belonging to a record (any of its ids). */
export function photosFor(items: readonly QueuedItem[], matches: readonly EvidenceMatch[]): QueuedItem[] {
  if (matches.length === 0) return [];
  return items.filter((i) => isPhotoFor(i, matches));
}

/** Per-state counts of queued photos. Every queued photo is on the phone, sending, or stuck. */
export function countEvidence(items: readonly QueuedItem[], now: number = Date.now()): EvidenceCounts {
  const tally: Record<Exclude<EvidenceState, 'received'>, number> = { 'on-phone': 0, uploading: 0, 'needs-retry': 0 };
  for (const item of items) {
    const state = resolveEvidenceState({ queued: item, now });
    if (state && state !== 'received') tally[state] += 1;
  }
  return { onPhone: tally['on-phone'], uploading: tally.uploading, needsRetry: tally['needs-retry'] };
}

export function evidenceTotal(c: EvidenceCounts): number {
  return c.onPhone + c.uploading + c.needsRetry;
}

/** `"3 photos"` / `"1 photo"`. */
export function photoCount(n: number): string {
  return `${n} photo${n === 1 ? '' : 's'}`;
}
