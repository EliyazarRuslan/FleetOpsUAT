'use client';

import { tablistKeyDown } from '@/components/ui/tabs';
import { GROUP_LABEL, GROUP_ORDER, type SettingsNavItem } from './settingsNav';

/* The three responsive faces of the Settings section switcher:
 * desktop sidebar (lg+), tablet tab rail (md–lg), mobile <select> (<md).
 * All three are purely presentational — the page owns the active id. */

interface NavChromeProps {
  items: SettingsNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
}

/** Desktop sidebar — grouped list with a "find a setting" filter. */
export function SettingsSidebarNav({
  items,
  activeId,
  onSelect,
  filter,
  onFilterChange,
}: NavChromeProps & { filter: string; onFilterChange: (value: string) => void }) {
  return (
    <nav
      aria-label="Settings sections"
      className="hidden lg:flex w-56 shrink-0 flex-col border-r border-neutral-100 bg-white py-4"
    >
      {/* Find a setting — filters the section list by name */}
      <div className="px-3 pb-3">
        <div className="relative">
          <svg aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
          </svg>
          <input
            type="text"
            aria-label="Find a setting"
            placeholder="Find a setting…"
            value={filter}
            onChange={(e) => onFilterChange(e.target.value)}
            className="h-8 w-full rounded-lg border border-neutral-200 bg-white pl-8 pr-2 text-xs text-charcoal placeholder:text-neutral-400 focus:border-charcoal focus:outline-none"
          />
        </div>
      </div>
      <div className="space-y-5 px-2">
        {items.length === 0 && (
          <p className="px-3 text-xs italic text-neutral-400">No setting matches “{filter.trim()}”.</p>
        )}
        {GROUP_ORDER.map((group) => {
          const groupItems = items.filter((i) => i.group === group);
          if (groupItems.length === 0) return null;
          return (
            <div key={group}>
              <p className="label-eyebrow mb-1.5 px-3 text-[var(--color-primary-dark)]">
                {GROUP_LABEL[group]}
              </p>
              <div className="space-y-0.5">
                {groupItems.map((item) => {
                  const isActive = activeId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelect(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-neutral-100 text-charcoal' : 'text-neutral-500 hover:bg-neutral-50 hover:text-charcoal'}`}
                    >
                      <svg className="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                      </svg>
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}

/** Tablet (md–lg) — horizontal snap-scroll tab bar with edge fade. */
export function SettingsTabRail({ items, activeId, onSelect }: NavChromeProps) {
  return (
    <div
      className="hidden md:block lg:hidden sticky top-0 z-10 border-b border-neutral-100 bg-white"
    >
      <div className="relative">
        <div
          role="tablist"
          aria-label="Settings sections"
          className="tab-rail-scroll flex gap-1.5 snap-x snap-mandatory px-3 py-2 scrollbar-none"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {items.map((item) => {
            const isActive = activeId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                data-tab-id={item.id}
                onKeyDown={tablistKeyDown(items.map((i) => i.id), activeId, onSelect)}
                onClick={() => onSelect(item.id)}
                className={`snap-start shrink-0 flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${isActive ? 'bg-charcoal text-white' : 'text-neutral-500 hover:bg-neutral-100'}`}
              >
                <svg className="size-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
                </svg>
                {item.label}
              </button>
            );
          })}
        </div>
        {/* Edge fades */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-linear-to-r from-white to-transparent" aria-hidden />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-linear-to-l from-white to-transparent" aria-hidden />
      </div>
    </div>
  );
}

/** Mobile (<md) — grouped dropdown selector. */
export function SettingsMobileSelect({
  items,
  activeId,
  activeLabel,
  onSelect,
}: NavChromeProps & { activeLabel: string }) {
  return (
    <div className="md:hidden sticky top-0 z-10 border-b border-neutral-100 bg-white px-4 py-3">
      <label htmlFor="settings-section" className="label-th block mb-1">Section</label>
      <div className="relative">
        <select
          id="settings-section"
          value={activeId}
          onChange={(e) => onSelect(e.target.value)}
          className="w-full appearance-none rounded-lg border border-neutral-200 bg-white px-3 py-2.5 pr-9 text-sm font-medium text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
        >
          {GROUP_ORDER.map((group) => {
            const groupItems = items.filter((i) => i.group === group);
            if (groupItems.length === 0) return null;
            return (
              <optgroup key={group} label={GROUP_LABEL[group]}>
                {groupItems.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </optgroup>
            );
          })}
        </select>
        <svg
          aria-hidden
          className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400"
          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      </div>
      <p className="sr-only" aria-live="polite">Showing {activeLabel}</p>
    </div>
  );
}
