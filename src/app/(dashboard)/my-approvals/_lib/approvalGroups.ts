import { slaIndicator } from '../_components/approvalCard.helpers';
import type { PendingItem } from '../_components/ApprovalQueueCard';

/**
 * Sentence-case labels for the known object types. Unmapped types fall back
 * to a generic humanizer so they never render as a raw SCREAMING_SNAKE key.
 */
const OBJECT_TYPE_LABELS: Record<string, string> = {
  QUOTATION: 'Quotations',
  DETAILING_REOPEN: 'Job reopens',
  USER_REGISTRATION: 'User registrations',
};

export function humanizeObjectType(objectType: string): string {
  const known = OBJECT_TYPE_LABELS[objectType];
  if (known) return known;
  const words = objectType.toLowerCase().replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Stable display order — known types first, then anything unexpected. */
const GROUP_ORDER = ['QUOTATION', 'DETAILING_REOPEN', 'USER_REGISTRATION'];

export interface ApprovalGroup {
  objectType: string;
  label: string;
  items: PendingItem[];
}

export function groupByObjectType(items: readonly PendingItem[]): ApprovalGroup[] {
  const buckets = new Map<string, PendingItem[]>();
  for (const item of items) {
    buckets.set(item.objectType, [...(buckets.get(item.objectType) ?? []), item]);
  }
  const rank = (type: string) => {
    const i = GROUP_ORDER.indexOf(type);
    return i === -1 ? GROUP_ORDER.length : i;
  };
  return Array.from(buckets, ([objectType, groupItems]) => ({
    objectType,
    label: humanizeObjectType(objectType),
    items: groupItems,
  })).sort((a, b) => rank(a.objectType) - rank(b.objectType) || a.label.localeCompare(b.label));
}

export interface SlaCounts {
  overdue: number;
  dueSoon: number;
}

export function countSla(items: readonly PendingItem[], now: number = Date.now()): SlaCounts {
  return items.reduce<SlaCounts>(
    (acc, item) => {
      const state = slaIndicator(item.dueAt, item.slaMinutes, now);
      if (state === 'overdue') return { ...acc, overdue: acc.overdue + 1 };
      if (state === 'due-soon') return { ...acc, dueSoon: acc.dueSoon + 1 };
      return acc;
    },
    { overdue: 0, dueSoon: 0 },
  );
}
