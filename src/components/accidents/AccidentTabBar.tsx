'use client';

import Tabs from '@/components/ui/tabs';
import { REGISTER_TABS, type AccidentTabKey } from '@/lib/accidentCases';
import { TAB_LABEL } from './accidentLabels';

interface AccidentTabBarProps {
  activeTab: AccidentTabKey;
  onTabChange: (tab: AccidentTabKey) => void;
  /** Total for the active tab only — avoids stale cross-tab counts. */
  activeCount?: number | null;
}

export default function AccidentTabBar({ activeTab, onTabChange, activeCount }: AccidentTabBarProps) {
  const items = REGISTER_TABS.map((tab) => ({
    id: tab.key,
    label: TAB_LABEL[tab.key],
    count: tab.key === activeTab && activeCount != null ? activeCount : undefined,
  }));
  return <Tabs items={items} value={activeTab} onChange={onTabChange} ariaLabel="Accident registers" />;
}
