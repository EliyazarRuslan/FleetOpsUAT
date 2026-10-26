// Damage assessment tabs live in the URL (?tab&scope&page&assessment) beside
// the checks filters, so a queue — or one assessment — can be pasted to a
// colleague. No ?tab = the checks list, exactly as before.
import type { AssessmentListFilter } from '@/lib/damageBilling/assessmentSchemas';

export const ASSESS_TABS = ['checks', 'to-assess', 'needs-manager', 'assessments'] as const;
export type AssessTab = (typeof ASSESS_TABS)[number];

/** Assessments tab: open (DRAFT / PENDING_MANAGER / READY) or everything. */
export type AssessScope = 'open' | 'all';

export interface AssessState {
  tab: AssessTab;
  scope: AssessScope;
  page: number;
  assessmentId: string | null;
}

type ParamReader = { get(name: string): string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assessStateFromParams(params: ParamReader): AssessState {
  const tab = params.get('tab') ?? '';
  const page = Number(params.get('page'));
  const id = (params.get('assessment') ?? '').trim();
  return {
    tab: (ASSESS_TABS as readonly string[]).includes(tab) ? (tab as AssessTab) : 'checks',
    scope: params.get('scope') === 'all' ? 'all' : 'open',
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    assessmentId: UUID.test(id) ? id : null,
  };
}

/** The list filter behind a tab; the checks tab shows the "To assess" counts. */
export function listFilterOf(s: Pick<AssessState, 'tab' | 'scope'>): AssessmentListFilter {
  if (s.tab === 'assessments') return s.scope;
  if (s.tab === 'needs-manager') return 'needs-manager';
  return 'to-assess';
}

/** Href for an assessment tab (never the checks tab — that keeps its own filters). */
export function assessHref(s: AssessState): string {
  const p = new URLSearchParams({ tab: s.tab });
  if (s.tab === 'assessments' && s.scope === 'all') p.set('scope', 'all');
  if (s.page > 1) p.set('page', String(s.page));
  if (s.assessmentId) p.set('assessment', s.assessmentId);
  return `/vehicle-checks?${p.toString()}`;
}

export interface AssessTabItem { id: AssessTab; label: string; count?: number; countTone?: 'neutral' | 'warning' | 'danger' }

/**
 * Tabs the user can use: "To assess" for assessors, "Needs manager" for
 * approve-raise holders, "Assessments" for either. Counts once loaded.
 */
export function tabItemsOf(
  counts: { toAssess: number; needsManager: number; open: number } | undefined,
  can: { assess: boolean; approve: boolean },
): AssessTabItem[] {
  return [
    { id: 'checks', label: 'All checks' },
    ...(can.assess ? [{ id: 'to-assess' as const, label: 'To assess', count: counts?.toAssess, countTone: 'warning' as const }] : []),
    ...(can.approve ? [{ id: 'needs-manager' as const, label: 'Needs manager', count: counts?.needsManager, countTone: 'danger' as const }] : []),
    { id: 'assessments', label: 'Assessments', count: counts?.open },
  ];
}
