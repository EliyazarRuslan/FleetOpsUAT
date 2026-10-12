import { fmtDate, fmtDateTime } from '@/lib/format/date';
import type { PendingItem } from './ApprovalQueueCard';

/** Fraction of the SLA window (counting back from dueAt) considered "due soon". */
const DUE_SOON_WINDOW_FRACTION = 0.2;

/** Shown when neither the object nor the workflow initiator carries a name. */
export const UNKNOWN_REQUESTER = 'Unknown requester';

export type SlaState = 'overdue' | 'due-soon' | null;

/** Derived (never persisted) overdue/due-soon state, computed at render time. */
export function slaIndicator(
  dueAt: string | null,
  slaMinutes: number | null,
  now: number = Date.now(),
): SlaState {
  if (!dueAt) return null;
  const dueMs = Date.parse(dueAt);
  if (Number.isNaN(dueMs)) return null;
  if (now > dueMs) return 'overdue';
  if (slaMinutes != null && now >= dueMs - slaMinutes * 60_000 * DUE_SOON_WINDOW_FRACTION) {
    return 'due-soon';
  }
  return null;
}

/** Compact relative age: "5m ago", "3h ago", "2d ago", else the shared date format. */
export function formatAge(iso: string | null, now: number = Date.now()): string {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const mins = Math.floor((now - then) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return fmtDate(iso, iso);
}

export function fullTimestamp(iso: string | null): string {
  return fmtDateTime(iso, iso ?? '—');
}

/** Human label for the approval's target — vehicle · job number when resolved, else the raw id. */
export function itemTitle(item: Pick<PendingItem, 'title' | 'objectId'>): string {
  return item.title ?? `#${item.objectId}`;
}

/** A bare numeric id is not a name ("42" from a projector writing actorUserId). */
const NUMERIC_ID = /^\d+$/;

function asName(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text && !NUMERIC_ID.test(text) ? text : null;
}

/**
 * Who asked for this. A mobile CCR request is raised by the system on the
 * CCR's behalf, so the object's own requester wins when it records a name;
 * then the workflow initiator's name. Never falls back to a raw user id.
 */
export function requesterLabel(item: Pick<PendingItem, 'requestedBy' | 'initiatorName'>): string {
  return asName(item.requestedBy) ?? asName(item.initiatorName) ?? UNKNOWN_REQUESTER;
}

/** The requester's name, or null when only an id / nothing is recorded. */
export function requesterName(item: Pick<PendingItem, 'requestedBy' | 'initiatorName'>): string | null {
  const label = requesterLabel(item);
  return label === UNKNOWN_REQUESTER ? null : label;
}
