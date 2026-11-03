'use client';

import { useSectionRunOrder, type RailRunOrder } from '@/app/(dashboard)/command-center/_lib/useSectionRunOrder';
import { withGrip, type RowGrip } from '@/app/(dashboard)/command-center/_components/run-order/withGrip';
import { waitListPage, type useWaitListTriage, type WaitJob } from './useWaitListTriage';

/** A Wait List row's grip + drag preview, or undefined without a run order. */
export type RowOrder = (job: WaitJob) => RowGrip | undefined;

type Triage = Pick<ReturnType<typeof useWaitListTriage>, 'sort' | 'ageFilter' | 'search' | 'page' | 'sorted' | 'oldestFirst'>;

/** Why the Wait List's run order is paused right now (first one wins). */
export function waitListBlockers(t: Pick<Triage, 'sort' | 'ageFilter' | 'search'>, config?: RailRunOrder) {
  return [
    t.sort !== 'run' && 'Sort by Run order to reorder',
    t.ageFilter !== 'all' && 'Clear the age filter to reorder',
    t.search.trim() !== '' && 'Clear the search to reorder',
    config?.picFiltered && 'Clear the Job PIC filter to reorder',
  ];
}

/**
 * The Wait List's run order: the whole list (oldest first, ranked jobs on
 * top) is the run order; the page on screen is reordered in place, its
 * position numbers count across pages. While a sort, age filter or search is
 * on the grips are paused and the list shows the triage order.
 */
export function useWaitListRunOrder(t: Triage, config?: RailRunOrder) {
  const runOrder = useSectionRunOrder({
    section: 'WAITLIST',
    date: config?.date ?? '',
    rows: t.oldestFirst,
    blockers: waitListBlockers(t, config),
    off: !config,
  });
  const list = runOrder.availability.kind === 'enabled' ? runOrder.ordered : t.sorted;
  const page = waitListPage(list, t.page, t.ageFilter, t.sort);
  const api = runOrder.api;
  const rowOf = api?.bind(page.visible, page.start);
  const rowOrder: RowOrder = (job) =>
    api && rowOf ? withGrip(api, rowOf(job, page.visible.indexOf(job)), job.vehicleNumber ?? '') : undefined;
  return { api, page, rowOrder };
}
