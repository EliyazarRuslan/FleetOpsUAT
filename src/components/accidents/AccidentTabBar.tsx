'use client';

import Tabs from '@/components/ui/tabs';
import { REGISTER_TABS, type AccidentTabKey } from '@/lib/accidentCases';
import { TAB_LABEL } from './accidentLabels';

interface AccidentTabBarProps {
  activeTab: AccidentTabKey;
  onTabChange: (tab: AccidentTabKey) => void;
  /** Register totals per tab (null while loading) — both tabs show a count. */
  counts: Partial<Record<AccidentTabKey, number | null>>;
}

export default function AccidentTabBar({ activeTab, onTabChange, counts }: AccidentTabBarProps) {
  const items = REGISTER_TABS.map((tab) => ({
    id: tab.key,
    label: TAB_LABEL[tab.key],
    count: counts[tab.key] ?? undefined,
  }));
  return <Tabs items={items} value={activeTab} onChange={onTabChange} ariaLabel="Accident registers" />;
}
