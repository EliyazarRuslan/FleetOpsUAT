'use client';

import { useUrlString } from '@/hooks/useUrlState';
import { kpiSectionVisible, parseKpiFocus, toggleKpiFocus, type KpiFocus, type KpiSection } from './kpiFocus';

/**
 * The KPI tile filter, kept in `?kpi=` so a narrowed board can be refreshed
 * or shared. `toggle` returns the new focus so the caller can scroll to it.
 */
export function useKpiFocus(slotKeys: readonly string[]) {
  const [raw, setRaw] = useUrlString('kpi');
  const focus = parseKpiFocus(raw, slotKeys);
  const toggle = (clicked: string): KpiFocus | null => {
    const next = toggleKpiFocus(focus, clicked);
    setRaw(next);
    return next;
  };
  const visible = (section: KpiSection) => kpiSectionVisible(focus, section);
  return { focus, toggle, visible };
}
