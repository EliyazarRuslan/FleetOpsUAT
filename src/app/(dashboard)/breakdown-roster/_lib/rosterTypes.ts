import type { RosterCrewMember, RosterDay } from '@/lib/breakdownRoster/types';

/** GET /api/breakdown-roster?from&to payload. */
export interface RosterMonthData {
  days: RosterDay[];
  crew: RosterCrewMember[];
  holidays: string[];
}

/** Editable roster columns — the `field` argument of a staged edit. */
export type RosterField = 'main' | 'standby2' | 'standby3' | 'remarks';

export const QK_ROSTER = 'breakdown-roster';
export const QK_RATES = 'breakdown-roster-rates';
export const QK_PAYOUT = 'breakdown-roster-payout';
export const QK_ADJUSTMENTS = 'breakdown-roster-adjustments';
