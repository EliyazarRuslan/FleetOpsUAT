/**
 * Pure list logic for the Recovery screen: pool ordering, what a tap does,
 * the lead-sheet toasts, and the Yours / Open pool / Taken grouping.
 * Behaviour of `sortPool`, `recoveryTapAction` and `LEAD_ACTION_TOAST` is
 * unchanged from the page-local versions they replace.
 */
import type { RecoveryListItem } from '@/components/mobile/RecoveryRow';

/** Which list a screen shows: Recovery = 'active', Completed jobs → Recovery = 'completed'. */
export type RecoveryTab = 'active' | 'completed';

/** Toast after a decision-sheet action; anything unlisted = pending replacement. */
export const LEAD_ACTION_TOAST: Partial<Record<string, string>> = {
  CANCEL: 'Job cancelled',
  PEND: 'Job pended',
  RETURN_POOL: 'Job returned to the pool',
};

export const leadSheetSubtitle = (isLead: boolean): string =>
  isLead ? 'No. 1 SRT — decide what happens with this job' : 'Decide what happens with this job';

/** Ownership band: 0 mine, 1 unclaimed (no holder), 2 taken by someone else. */
export function poolBand(r: RecoveryListItem): 0 | 1 | 2 {
  if (r.mine) return 0;
  return r.assigneeName ? 2 : 1;
}

/** Pool ordering: mine → unclaimed → taken; urgent first inside each band; newest first. */
export function sortPool(list: readonly RecoveryListItem[]): RecoveryListItem[] {
  const urgent = (r: RecoveryListItem) => (r.urgency?.toUpperCase() === 'URGENT' ? 0 : 1);
  return [...list].sort(
    (a, b) => poolBand(a) - poolBand(b) || urgent(a) - urgent(b) || b.reportedAt.localeCompare(a.reportedAt),
  );
}

/**
 * What a tap on a pool row does: rostered SRTs (No. 1–3) get the decision
 * sheet for active breakdowns; the holder gets their member sheet; anyone
 * else reviews read-only. Accidents and completed cases open directly.
 */
export function recoveryTapAction(
  r: RecoveryListItem,
  tab: RecoveryTab,
  canDecide: boolean,
): 'decide' | 'member' | 'review' | 'open' {
  const isBreakdown = (r.incidentType ?? 'BREAKDOWN').toUpperCase() !== 'ACCIDENT';
  if (tab !== 'active' || !isBreakdown) return 'open';
  if (canDecide) return 'decide';
  return r.mine ? 'member' : 'review';
}

export type PoolGroupKey = 'mine' | 'pool' | 'taken';

export interface PoolGroup {
  key: PoolGroupKey;
  title: string;
  hint: string;
  items: RecoveryListItem[];
}

const GROUPS: readonly Omit<PoolGroup, 'items'>[] = [
  { key: 'mine', title: 'Yours', hint: 'Jobs you hold. Tap to continue.' },
  { key: 'pool', title: 'Open pool', hint: 'Not taken yet. First to accept gets the job.' },
  { key: 'taken', title: 'Taken by others', hint: 'Held by another SRT. Tap to review.' },
];

/** Splits an already-sorted pool into non-empty Yours / Open pool / Taken groups (order kept). */
export function groupPool(sorted: readonly RecoveryListItem[]): PoolGroup[] {
  return GROUPS.map((g, band) => ({ ...g, items: sorted.filter((r) => poolBand(r) === band) })).filter(
    (g) => g.items.length > 0,
  );
}

export const RECOVERY_COPY = {
  activeEmpty: {
    title: 'No open recoveries right now',
    description: 'New breakdowns and accidents appear here as soon as they are reported.',
  },
  completedEmpty: {
    title: 'No completed recoveries',
    description: 'Recoveries you finished (at workshop or resolved) from the last 60 days appear here.',
  },
  offlineEmpty: {
    title: "Can't check recoveries while offline",
    description: 'No recoveries are saved on this phone. Reconnect and refresh to check again.',
  },
  error: {
    title: 'Could not load recoveries',
    description: 'This does not mean there are none. Try again.',
  },
} as const;
