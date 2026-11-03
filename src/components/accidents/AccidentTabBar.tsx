'use client';

import Tabs from '@/components/ui/tabs';
import { REGISTER_TABS, type AccidentTabKey } from '@/lib/accidentCases';
import { TAB_LABEL } from './accidentLabels';

/** The incident-case view beside the registers (accident management, behind ACCIDENT_SAS_ENABLED). */
export type AccidentViewKey = AccidentTabKey | 'incidents';

interface AccidentTabBarProps {
  activeTab: AccidentViewKey;
  onTabChange: (tab: AccidentViewKey) => void;
  /** Register totals per tab (null while loading) — both tabs show a count. */
  counts: Partial<Record<AccidentTabKey, number | null>>;
  /** Show the Incidents tab (flag on). */
  withIncidents?: boolean;
}

export default function AccidentTabBar({ activeTab, onTabChange, counts, withIncidents = false }: AccidentTabBarProps) {
  const items: Array<{ id: AccidentViewKey; label: string; count?: number }> = REGISTER_TABS.map((tab) => ({
    id: tab.key,
    label: TAB_LABEL[tab.key],
    count: counts[tab.key] ?? undefined,
  }));
  if (withIncidents) items.push({ id: 'incidents', label: 'Incidents' });
  return <Tabs items={items} value={activeTab} onChange={onTabChange} ariaLabel="Accident registers" />;
}
