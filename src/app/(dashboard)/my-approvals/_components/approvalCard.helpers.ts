import type { PendingItem } from './ApprovalQueueCard';

/** Fraction of the SLA window (counting back from dueAt) considered "due soon". */
const DUE_SOON_WINDOW_FRACTION = 0.2;

/** Derived (never persisted) overdue/due-soon state, computed at render time. */
export function slaIndicator(
  dueAt: string | null,
  slaMinutes: number | null,
): 'overdue' | 'due-soon' | null {
  if (!dueAt) return null;
  const dueMs = Date.parse(dueAt);
  if (Number.isNaN(dueMs)) return null;
  const now = Date.now();
  if (now > dueMs) return 'overdue';
  if (slaMinutes != null && now >= dueMs - slaMinutes * 60_000 * DUE_SOON_WINDOW_FRACTION) {
    return 'due-soon';
  }
  return null;
}

/** Compact relative age: "5m ago", "3h ago", "2d ago", else a short date. */
export function formatAge(iso: string | null): string {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const diffMs = Date.now() - then;
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-SG', {
    month: 'short',
    day: 'numeric',
    timeZone: 'Asia/Singapore',
  });
}

export function fullTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-SG', { timeZone: 'Asia/Singapore' });
}

/** Human label for the approval's target — vehicle · job number when resolved, else the raw id. */
export function itemTitle(item: PendingItem): string {
  return item.title ?? `#${item.objectId}`;
}

/** Who initiated the workflow instance. */
export function initiatorLabel(item: PendingItem): string {
  return item.initiatorName ?? `User ${item.initiatedBy}`;
}
