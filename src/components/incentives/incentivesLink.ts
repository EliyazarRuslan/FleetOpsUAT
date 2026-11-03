import { isValidMonth } from '@/lib/monthUtils';

/**
 * Deep links into /incentives (the Management Dashboard's Incentives tab
 * links here). The page has one view, the Employee Monthly Time Record, so
 * `tab` only ever selects it; `month` is 'yyyy-MM' and `crew` (alias
 * `person`) is the crew member's mobileUserId.
 *
 *   /incentives?tab=time-record&month=2026-10&crew=<mobileUserId>
 */

export const TIME_RECORD_TAB = 'time-record';

export interface IncentivesLink {
  tab: typeof TIME_RECORD_TAB;
  /** Valid 'yyyy-MM' or null (→ current Singapore month). */
  month: string | null;
  /** mobileUserId or null (→ first crew member with jobs that month). */
  crew: string | null;
}

interface ParamReader {
  get(name: string): string | null;
}

export function parseIncentivesLink(params: ParamReader): IncentivesLink {
  const month = params.get('month');
  const crew = (params.get('crew') ?? params.get('person') ?? '').trim();
  return {
    tab: TIME_RECORD_TAB,
    month: isValidMonth(month) ? month : null,
    crew: crew === '' ? null : crew,
  };
}

/** Canonical /incentives URL for a month and (optionally) a crew member. */
export function incentivesHref({ month, crew }: { month?: string | null; crew?: string | null }): string {
  const query = new URLSearchParams({ tab: TIME_RECORD_TAB });
  if (month && isValidMonth(month)) query.set('month', month);
  if (crew) query.set('crew', crew);
  return `/incentives?${query.toString()}`;
}
