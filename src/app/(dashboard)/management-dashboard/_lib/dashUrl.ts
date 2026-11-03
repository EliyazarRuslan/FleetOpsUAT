/**
 * URL state for /management-dashboard.
 *
 * Everything the four bands read lives in the query string so a link is
 * shareable and TV mode can be entered by URL. Mirrors
 * `breakdown-roster/_lib/rosterUrl.ts`.
 *
 *   ?tab=jobs|cce|incentives|crew|accidents&month=YYYY-MM&grain=day|week|month
 *   &cat=all|detailing|recovery&from=YYYY-MM-DD&to=YYYY-MM-DD&tv=1
 */

import { TAB_MODULES, type Cat, type DashTab, type Grain } from '@/lib/managementDashboard/types';
import { isValidMonth } from '@/lib/monthUtils';
import { todaySg } from '@/lib/sgTime';

export interface DashTabDef {
  key: DashTab;
  label: string;
  module: string;
  description: string;
}

export const DASH_TABS: readonly DashTabDef[] = [
  { key: 'jobs', label: 'Daily jobs', module: TAB_MODULES.jobs, description: 'Jobs created, completed and cancelled per day' },
  { key: 'cce', label: 'CCE productivity', module: TAB_MODULES.cce, description: 'Jobs raised per customer care executive' },
  { key: 'incentives', label: 'Incentives', module: TAB_MODULES.incentives, description: 'Monthly incentive payout per CCR / SRT' },
  { key: 'crew', label: 'Crew performance', module: TAB_MODULES.crew, description: 'Assigned versus completed jobs per crew member' },
  { key: 'accidents', label: 'Accidents', module: TAB_MODULES.accidents, description: 'Incident cases, repeat drivers, hotspots and repair cost' },
];

export const GRAIN_OPTIONS: readonly { key: Grain; label: string }[] = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
];

export const CAT_OPTIONS: readonly { key: Cat; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'detailing', label: 'Detailing' },
  { key: 'recovery', label: 'Recovery' },
];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface DashState {
  tab: DashTab;
  month: string;
  grain: Grain;
  cat: Cat;
  from?: string;
  to?: string;
  tv: boolean;
}

export function resolveTab(raw: string | null): DashTab {
  return DASH_TABS.some((t) => t.key === raw) ? (raw as DashTab) : 'jobs';
}

export function resolveGrain(raw: string | null): Grain {
  return GRAIN_OPTIONS.some((g) => g.key === raw) ? (raw as Grain) : 'day';
}

export function resolveCat(raw: string | null): Cat {
  return CAT_OPTIONS.some((c) => c.key === raw) ? (raw as Cat) : 'all';
}

export function resolveMonth(raw: string | null, fallback: string): string {
  return isValidMonth(raw) ? raw : fallback;
}

/** yyyy-mm-dd or undefined — the custom From/To pair. */
export function resolveIsoDate(raw: string | null): string | undefined {
  return raw && ISO_DATE.test(raw) ? raw : undefined;
}

/** The `?…` the API routes read. Tab and TV mode are page-only state. */
export function toQuery(state: DashState): string {
  const params = new URLSearchParams({ month: state.month, grain: state.grain, cat: state.cat });
  if (state.from) params.set('from', state.from);
  if (state.to) params.set('to', state.to);
  return `?${params.toString()}`;
}

/** The shareable page URL for a state. */
export function buildDashUrl(state: DashState): string {
  const params = new URLSearchParams({ tab: state.tab, month: state.month, grain: state.grain, cat: state.cat });
  if (state.from) params.set('from', state.from);
  if (state.to) params.set('to', state.to);
  if (state.tv) params.set('tv', '1');
  return `/management-dashboard?${params.toString()}`;
}

/** Read the whole state out of a query string in one place. */
export function readDashState(get: (key: string) => string | null, fallbackMonth: string): DashState {
  const tab = resolveTab(get('tab'));
  const month = resolveMonth(get('month'), fallbackMonth);
  const from = resolveIsoDate(get('from'));
  const to = resolveIsoDate(get('to'));
  const today = todaySg();
  const monthToDate = tab !== 'incentives' && month === today.slice(0, 7) && !from && !to;
  return {
    tab,
    month,
    grain: resolveGrain(get('grain')),
    cat: resolveCat(get('cat')),
    from: monthToDate ? `${month}-01` : from,
    to: monthToDate ? today : to,
    tv: get('tv') === '1',
  };
}

/** Where TV mode's cycle opens: the tab being viewed, else the first granted one. */
export function tvStartIndex(tabs: readonly { key: DashTab }[], current: DashTab): number {
  return Math.max(0, tabs.findIndex((tab) => tab.key === current));
}
