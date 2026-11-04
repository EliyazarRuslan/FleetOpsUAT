// /pre-open state lives in the URL (?tab&status&q&page&check), so a queue — or
// one check — can be pasted to a colleague. Defaults are dropped from the href.
// The tab vocabulary mirrors src/server/preopen/list.ts (the server module
// imports the DB pool, so it cannot be imported here); the GET route's zod
// schema rejects anything else.
import type { TabItem } from '@/components/ui/tabs/types';
import { CHECK_STATUSES, type CheckStatus } from '@/lib/preopen/types';

export const PREOPEN_TABS = ['prep', 'qc', 'all'] as const;
export type PreopenTab = (typeof PREOPEN_TABS)[number];

/** Same cap as the list route's `q` (z.string().trim().max(50)). */
export const SEARCH_MAX = 50;

export interface PreopenPageState {
  tab: PreopenTab;
  page: number;
  /** The open check (drawer), a UUID. */
  check: string | null;
  /** Plate or ref search; '' when none. */
  q: string;
  /** Status filter, All tab only. */
  status: CheckStatus | null;
}

/** The list query part of the page state (no drawer). */
export type PreopenListState = Pick<PreopenPageState, 'tab' | 'page' | 'q' | 'status'>;

type ParamReader = { get(name: string): string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const oneOf = <T extends string>(values: readonly T[], raw: string | null): T | null =>
  (values as readonly string[]).includes(raw ?? '') ? (raw as T) : null;

export function stateFromParams(params: ParamReader): PreopenPageState {
  const tab = oneOf(PREOPEN_TABS, params.get('tab')) ?? 'prep';
  const page = Number(params.get('page'));
  const check = (params.get('check') ?? '').trim();
  return {
    tab,
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    check: UUID.test(check) ? check : null,
    q: (params.get('q') ?? '').trim().slice(0, SEARCH_MAX),
    status: tab === 'all' ? oneOf(CHECK_STATUSES, params.get('status')) : null,
  };
}

/** Href for a page state; defaults (prep, page 1, no search, no check) are dropped. */
export function pageHref(s: PreopenPageState): string {
  const p = new URLSearchParams();
  if (s.tab !== 'prep') p.set('tab', s.tab);
  if (s.tab === 'all' && s.status) p.set('status', s.status);
  if (s.page > 1) p.set('page', String(s.page));
  if (s.q.trim()) p.set('q', s.q.trim());
  if (s.check) p.set('check', s.check);
  const qs = p.toString();
  return qs ? `/pre-open?${qs}` : '/pre-open';
}

export type PreopenTabItem = TabItem<PreopenTab>;

/**
 * The tabs: Prep and All for every viewer; QC for QC Leads (preopen:qc-sign)
 * and stays visible, read-only, to viewers. Badge counts once loaded.
 */
export function tabItemsOf(
  counts: { prep: number; qc: number } | undefined,
  can: { view: boolean; qcSign: boolean },
): PreopenTabItem[] {
  return [
    { id: 'prep', label: 'Prep', count: counts?.prep, countTone: 'warning' },
    ...(can.qcSign || can.view ? [{ id: 'qc' as const, label: 'QC', count: counts?.qc, countTone: 'warning' as const }] : []),
    { id: 'all', label: 'All' },
  ];
}
