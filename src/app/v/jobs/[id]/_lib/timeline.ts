import type { VendorTimelineEntry, VendorTimelineKind } from '../../../_lib/types';

const LABEL: Readonly<Record<VendorTimelineKind, string>> = {
  RELEASED: 'Released to you',
  SUBMITTED: 'Quote submitted',
  AMENDED: 'Quote amended',
  WITHDRAWN: 'Quote withdrawn',
  APPROVED: 'Approved',
  REJECTED: 'Needs changes',
  AUTHORISED: 'Authorised to proceed',
  READY_RETURN: 'Ready to return',
  SUPPLEMENTARY: 'Additional quote submitted',
};

/** Revision suffix only where a revision number means something to the vendor. */
const WITH_REVISION: ReadonlySet<VendorTimelineKind> = new Set(['SUBMITTED', 'AMENDED']);

export function timelineLabel(entry: Pick<VendorTimelineEntry, 'kind' | 'revision'>): string {
  const base = LABEL[entry.kind] ?? entry.kind;
  return WITH_REVISION.has(entry.kind) && entry.revision != null ? `${base} (r${entry.revision})` : base;
}

/** Oldest first; the server already orders, this only guards against drift. */
export function orderTimeline(entries: readonly VendorTimelineEntry[]): VendorTimelineEntry[] {
  return entries
    .map((e, i) => ({ e, i, t: Date.parse(e.at) }))
    .sort((a, b) => (a.t - b.t) || (a.i - b.i))
    .map(({ e }) => e);
}
