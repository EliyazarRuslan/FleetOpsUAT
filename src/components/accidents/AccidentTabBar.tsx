'use client';

import { isAccidentTabKey, REGISTER_TABS, type AccidentTabKey } from '@/lib/accidentCases';

interface AccidentTabBarProps {
  activeTab: AccidentTabKey;
  onTabChange: (tab: AccidentTabKey) => void;
  /** Total for the active tab only — avoids stale cross-tab counts. */
  activeCount?: number | null;
}

export default function AccidentTabBar({ activeTab, onTabChange, activeCount }: AccidentTabBarProps) {
  return (
    <div className="flex flex-nowrap gap-1.5 overflow-x-auto scrollbar-none rounded-xl bg-neutral-100 p-1">
      {REGISTER_TABS.map((tab) => {
        const isActive = tab.key === activeTab;
        return (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              if (isAccidentTabKey(tab.key)) onTabChange(tab.key);
            }}
            aria-pressed={isActive}
            className={`interactive shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
              isActive ? 'bg-surface-raised text-ink shadow-sm' : 'text-neutral-500 hover:bg-surface-raised/50 hover:text-ink'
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
