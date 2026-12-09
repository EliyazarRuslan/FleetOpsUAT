'use client';

import { useRef, useState } from 'react';
import { FIRST_TAB_BY_GROUP, isFormTab, TAB_GROUP, type LimousineTab, type TabGroup } from '../_lib/limousineTabs';

/**
 * The open tab, and each section's last sub-tab (clicking Jobs / Rates / Accounts
 * returns there — read only on that click, so kept in a ref, not state).
 * `onShowForm` runs when the job form comes into view from another tab, the
 * moment its panels start over from their starting values; `keepDrafts` skips it
 * when the caller has just set them itself.
 */
export function useLimousineTabs(onShowForm: () => void) {
  // Opens on Limousine → Jobs (the first section).
  const [activeTab, setActiveTabState] = useState<LimousineTab>('existing');
  const lastTabByGroup = useRef<Record<TabGroup, LimousineTab>>({ ...FIRST_TAB_BY_GROUP });

  function setActiveTab(tab: LimousineTab, { keepDrafts = false } = {}) {
    lastTabByGroup.current = { ...lastTabByGroup.current, [TAB_GROUP[tab]]: tab };
    if (!keepDrafts && isFormTab(tab) && !isFormTab(activeTab)) onShowForm();
    setActiveTabState(tab);
  }

  return {
    activeTab,
    activeGroup: TAB_GROUP[activeTab],
    setActiveTab,
    lastTabOf: (group: TabGroup) => lastTabByGroup.current[group],
  };
}
