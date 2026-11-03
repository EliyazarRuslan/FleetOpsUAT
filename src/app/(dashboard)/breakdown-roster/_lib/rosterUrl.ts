/** URL state for /breakdown-roster — tab + month live in the query string so links are shareable. */

import type { TabItem } from '@/components/ui/tabs';
import { isValidMonth } from '@/lib/monthUtils';

// Month helpers now live in src/lib/monthUtils.ts (shared with the Management
// Dashboard). Re-exported here so existing roster imports keep working.
export { isValidMonth, shiftMonth, fmtMonthLabel } from '@/lib/monthUtils';

export type RosterTab = 'roster' | 'rates' | 'payout';

export const ROSTER_TABS: readonly { key: RosterTab; label: string; description: string }[] = [
  { key: 'roster', label: 'Roster', description: 'Who is Main / Standby 2 / Standby 3 each day' },
  { key: 'rates', label: 'Rates', description: 'Duty-allowance rate card with effective dates' },
  { key: 'payout', label: 'Payout', description: 'Monthly duty allowance per SRT' },
];

/** Items for the shared <Tabs> strip. */
export const ROSTER_TAB_ITEMS: TabItem<RosterTab>[] = ROSTER_TABS.map((t) => ({ id: t.key, label: t.label }));

export function resolveTab(raw: string | null): RosterTab {
  return ROSTER_TABS.some((t) => t.key === raw) ? (raw as RosterTab) : 'roster';
}

export function resolveMonth(raw: string | null, fallback: string): string {
  return isValidMonth(raw) ? raw : fallback;
}

export function buildRosterUrl({ tab, month }: { tab: RosterTab; month: string }): string {
  const params = new URLSearchParams({ tab, month });
  return `/breakdown-roster?${params.toString()}`;
}
