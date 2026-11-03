'use client';

import { useCallback, useMemo, useState } from 'react';
import { usePagedRows } from '@/components/ui/table/usePagedRows';
import { computeDaysOut } from '@/components/replacements/daysOut';
import { useChainSummaries } from '@/hooks/useChainSummaries';
import { useCollapsedGroups } from '@/hooks/useCollapsedGroups';
import { useCoverLoads } from '@/hooks/useCoverLoads';
import { usePoolCategories } from '@/hooks/usePoolCategories';
import { usePoolCategoryOrder } from '@/hooks/usePoolCategoryOrder';
import { UNCATEGORISED } from '@/components/vehicle-availability/statusVocabulary';
import { compareVehicles, type SortKey, type SortState } from '../_components/poolSort';
import type { ReplacementVehicle } from '../_components/poolTypes';
import { buildPoolGroups } from './poolGroups';
import { hasReadyToReturnDate } from './readyToReturn';

/** The pool is ~70 vehicles, so 200/page keeps the grouped table on one page. */
export const POOL_PAGE_SIZE = 200;

/** Sorted, filtered and paged pool rows (days out always derived from Date Out). */
function usePoolRows(data: readonly ReplacementVehicle[] | undefined, readyOnly: boolean, resetKey: string) {
  // Default: Make & Model A→Z within each band; header clicks cycle asc → desc → off.
  const [sort, setSort] = useState<SortState | null>({ key: 'makeModel', dir: 1 });
  const vehicles = useMemo(() => {
    const rows = (data ?? []).map((v) => ({ ...v, daysOut: computeDaysOut(v.dateOut, { status: v.status }) }));
    const list = readyOnly ? rows.filter((v) => hasReadyToReturnDate(v.dateReadyToReturn)) : rows;
    return sort ? list.toSorted((a, b) => compareVehicles(a, b, sort)) : list;
  }, [data, readyOnly, sort]);
  const paged = usePagedRows(vehicles, `${resetKey}|${sort?.key ?? ''}|${sort?.dir ?? ''}`, POOL_PAGE_SIZE);
  const onSort = useCallback((key: SortKey) => {
    setSort((prev) => {
      if (prev?.key !== key) return { key, dir: 1 };
      return prev.dir === 1 ? { key, dir: -1 } : null;
    });
  }, []);
  return { vehicles, paged, sort, onSort };
}

/** Chain + cover-load lookups for the plates on the current page (one batched read each). */
function usePoolChains(pageVehicles: readonly ReplacementVehicle[]) {
  const chainRoots = useMemo(() => pageVehicles.map((v) => v.replacementFor), [pageVehicles]);
  const chains = useChainSummaries(chainRoots);
  const coverPlates = useMemo(() => pageVehicles.map((v) => v.vehicle), [pageVehicles]);
  const loads = useCoverLoads(coverPlates);
  const chainFor = useCallback((root: string | null) => (root ? chains.get(root.trim().toUpperCase()) : undefined), [chains]);
  const loadFor = useCallback((plate: string | null) => (plate ? loads.get(plate.trim().toUpperCase()) : undefined), [loads]);
  return { chainFor, loadFor };
}

/** Category bands with per-user collapse + order. */
function usePoolBands(pageVehicles: readonly ReplacementVehicle[]) {
  const { collapsed, toggle, collapseAll, expandAll } = useCollapsedGroups('pool');
  const { data: poolCategories } = usePoolCategories();
  const { applyOrder, move } = usePoolCategoryOrder();
  const groups = useMemo(
    () => buildPoolGroups(pageVehicles, (poolCategories ?? []).map((c) => c.name), applyOrder),
    [pageVehicles, poolCategories, applyOrder],
  );
  const orderedCategoryNames = useMemo(() => groups.flatMap(([n]) => (n !== UNCATEGORISED ? [n] : [])), [groups]);
  const managedNames = useMemo(() => new Set((poolCategories ?? []).flatMap((c) => (c.managed ? [c.name] : []))), [poolCategories]);
  return { groups, collapsed, toggle, collapseAll, expandAll, orderedCategoryNames, managedNames, move };
}

/** Everything the pool table / board renders from the loaded rows. */
export function usePoolView(data: readonly ReplacementVehicle[] | undefined, readyOnly: boolean, resetKey: string) {
  const rows = usePoolRows(data, readyOnly, resetKey);
  const chains = usePoolChains(rows.paged.rows);
  const bands = usePoolBands(rows.paged.rows);
  return { ...rows, ...chains, bands };
}
