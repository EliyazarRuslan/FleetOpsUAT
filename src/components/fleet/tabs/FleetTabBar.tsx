'use client';

import { cn } from '@/lib/utils';
import { FLEET_TABS } from './TabConfig';

interface FleetTabBarProps {
  activeTab: string;
  onTabChange: (tabId: string) => void;
  badgeCounts?: Record<string, number>;
}

const BADGE_STYLES = {
  count: 'bg-neutral-200 text-neutral-600',
  alert: 'bg-red-500 text-white',
  warn: 'bg-amber-500 text-white',
  chart: 'bg-indigo-500 text-white',
};

export default function FleetTabBar({ activeTab, onTabChange, badgeCounts }: FleetTabBarProps) {
  return (
    <div className="flex gap-0.5 overflow-x-auto rounded-xl bg-neutral-100 p-1" role="tablist" aria-label="Fleet modules">
      {FLEET_TABS.map((tab) => {
        const isActive = activeTab === tab.id;
        const count = badgeCounts?.[tab.id];
        const badgeText = count !== undefined ? count.toLocaleString() : tab.badge;

        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            onClick={() => onTabChange(tab.id)}
            className={cn(
              'shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap',
              isActive
                ? 'bg-white text-charcoal shadow-sm'
                : 'text-neutral-500 hover:text-charcoal hover:bg-white/50',
            )}
          >
            {tab.label}
            {badgeText && (
              <span className={cn(
                'ml-1.5 inline-block min-w-[18px] rounded-md px-1 py-0 text-center text-[9px] font-bold',
                BADGE_STYLES[tab.badgeType ?? 'count'],
              )}>
                {tab.id === 'overdue-summary' ? '📊' : badgeText}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
