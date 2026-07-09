'use client';

import { AVAILABILITY_TABS } from '@/lib/availabilityStatus';
import { isTabKey, type TabKey } from './types';

interface AvailabilityTabBarProps {
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  /** Total for the active tab only — avoids stale cross-tab counts in v1. */
  activeCount?: number | null;
}

export default function AvailabilityTabBar({ activeTab, onTabChange, activeCount }: AvailabilityTabBarProps) {
  return (
    <div className="flex flex-nowrap gap-1.5 overflow-x-auto scrollbar-none rounded-xl bg-neutral-100 p-1">
      {AVAILABILITY_TABS.map((tab) => {
        const isActive = tab.key === activeTab;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              if (isTabKey(tab.key)) onTabChange(tab.key);
            }}
            aria-pressed={isActive}
            className={`interactive shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
              isActive ? 'bg-white text-charcoal shadow-sm' : 'text-neutral-500 hover:bg-white/50 hover:text-charcoal'
            }`}
          >
            {tab.label}
            {isActive && activeCount != null && (
              <span className="ml-1.5 inline-block min-w-[18px] rounded-md bg-neutral-200 px-1 text-center text-xs font-bold text-neutral-600">
                {activeCount.toLocaleString()}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
