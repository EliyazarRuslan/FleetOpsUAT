'use client';

import { useRef, useEffect, useState } from 'react';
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

const VISIBLE_COUNT = 3;

export default function FleetTabBar({ activeTab, onTabChange, badgeCounts }: FleetTabBarProps) {
  const activeRef = useRef<HTMLButtonElement>(null);
  const hasMountedRef = useRef(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  // Scroll active tab into view; instant on mount (avoid layout shift), smooth on later changes
  useEffect(() => {
    if (!activeRef.current) return;
    activeRef.current.scrollIntoView({
      behavior: hasMountedRef.current ? 'smooth' : 'auto',
      block: 'nearest',
      inline: 'center',
    });
    hasMountedRef.current = true;
  }, [activeTab]);

  // Close dropdown on click outside or Escape
  useEffect(() => {
    if (!moreOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => { document.removeEventListener('mousedown', handleClick); document.removeEventListener('keydown', handleKey); };
  }, [moreOpen]);

  const visibleTabs = FLEET_TABS.slice(0, VISIBLE_COUNT);
  const overflowTabs = FLEET_TABS.slice(VISIBLE_COUNT);
  const activeInOverflow = overflowTabs.some((t) => t.id === activeTab);

  function renderTab(tab: typeof FLEET_TABS[number], isActive: boolean) {
    const count = badgeCounts?.[tab.id];
    const badgeText = count !== undefined ? count.toLocaleString() : tab.badge;

    return (
      <button
        type="button"
        key={tab.id}
        ref={isActive ? activeRef : undefined}
        onClick={() => { onTabChange(tab.id); setMoreOpen(false); }}
        className={cn(
          'snap-start shrink-0 rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap',
          isActive
            ? 'bg-surface-raised text-ink shadow-sm'
            : 'text-neutral-500 hover:text-ink hover:bg-surface-raised/50',
        )}
      >
        {tab.label}
        {badgeText && (
          <span className={cn(
            'ml-1.5 inline-block min-w-[18px] rounded-md px-1 py-0 text-center text-xs font-bold',
            BADGE_STYLES[tab.badgeType ?? 'count'],
          )}>
            {tab.id === 'overdue-summary' ? (
              <svg className="inline-block size-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
              </svg>
            ) : badgeText}
          </span>
        )}
      </button>
    );
  }

  return (
    <div className="relative min-w-0">
      <div className="flex flex-nowrap gap-1.5 overflow-x-auto snap-x scrollbar-none rounded-xl bg-neutral-100 p-1 pr-6">
        {/* On large screens, show all tabs */}
        <div className="hidden lg:contents">
          {FLEET_TABS.map((tab) => renderTab(tab, activeTab === tab.id))}
        </div>

        {/* On small/medium screens, show first N + "More" dropdown */}
        <div className="contents lg:hidden">
          {visibleTabs.map((tab) => renderTab(tab, activeTab === tab.id))}

          {overflowTabs.length > 0 && (
            <div ref={moreRef} className="relative shrink-0 snap-start">
              <button
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                className={cn(
                  'shrink-0 rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap inline-flex items-center gap-1',
                  activeInOverflow
                    ? 'bg-surface-raised text-ink shadow-sm'
                    : 'text-neutral-500 hover:text-ink hover:bg-surface-raised/50',
                )}
              >
                {activeInOverflow ? (
                  <span className="inline-block max-w-[8rem] truncate align-bottom">
                    {FLEET_TABS.find((t) => t.id === activeTab)?.label ?? 'More'}
                  </span>
                ) : (
                  'More'
                )}
                <svg className={cn('size-3 shrink-0 transition-transform', moreOpen && 'rotate-180')} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>
              {moreOpen && (
                <div className="absolute right-0 top-full z-50 mt-1 min-w-[180px] max-w-[min(280px,calc(100vw-2rem))] rounded-xl border border-neutral-200 bg-surface-raised py-1 shadow-lg">
                  {overflowTabs.map((tab) => {
                    const isActive = activeTab === tab.id;
                    const count = badgeCounts?.[tab.id];
                    const badgeText = count !== undefined ? count.toLocaleString() : tab.badge;
                    return (
                      <button
                        type="button"
                        key={tab.id}
                        onClick={() => { onTabChange(tab.id); setMoreOpen(false); }}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 px-3 py-2 text-xs sm:text-sm font-medium transition-colors',
                          isActive ? 'bg-neutral-100 text-ink' : 'text-neutral-600 hover:bg-neutral-50',
                        )}
                      >
                        <span className="truncate">{tab.label}</span>
                        {badgeText && (
                          <span className={cn(
                            'inline-block shrink-0 min-w-[18px] rounded-md px-1 py-0 text-center text-xs font-bold',
                            BADGE_STYLES[tab.badgeType ?? 'count'],
                          )}>
                            {badgeText}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {/* Right edge fade to hint at scrollable overflow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-1 right-1 w-8 rounded-r-xl bg-linear-to-l from-neutral-100 to-transparent lg:hidden"
      />
    </div>
  );
}
