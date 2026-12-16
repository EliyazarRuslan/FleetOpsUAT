'use client';

import SearchInput from '@/components/ui/SearchInput';
import Select from '@/components/ui/Select';
import { tablistKeyDown } from '@/components/ui/tabs';
import { GROUP_LABEL, GROUP_ORDER, type SettingsNavItem } from './settingsNav';

/* The three responsive faces of the Settings section switcher:
 * desktop sidebar (lg+), tablet tab rail (md–lg), mobile section picker (<md).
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
      className="hidden lg:flex w-56 shrink-0 flex-col border-r border-neutral-100 bg-surface-raised py-4"
    >
      {/* Find a setting — filters the section list by name */}
      <div className="px-3 pb-3">
        <SearchInput
          aria-label="Find a setting"
          placeholder="Find a setting…"
          title="Search by name or by what it configures, e.g. cron, permission, password"
          value={filter}
          onChange={(e) => onFilterChange(e.target.value)}
          onClear={() => onFilterChange('')}
        />
      </div>
      <div className="space-y-5 px-2">
        {items.length === 0 && (
          <p className="px-3 text-xs italic text-neutral-500">No setting matches “{filter.trim()}”.</p>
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
                      className={`dashboard-touch flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-neutral-100 text-ink' : 'text-neutral-500 hover:bg-neutral-50 hover:text-ink'}`}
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
      className="hidden md:block lg:hidden sticky top-0 z-10 border-b border-neutral-100 bg-surface-raised"
    >
      <div className="relative">
        <div
          role="tablist"
          aria-label="Settings sections"
          className="tab-rail-scroll flex gap-1.5 snap-x snap-mandatory px-3 py-2 scrollbar-none csp-static-5e99ed76591e"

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
                className={`dashboard-touch snap-start shrink-0 flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${isActive ? 'bg-inverse text-on-inverse' : 'text-neutral-500 hover:bg-neutral-100'}`}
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
        <div className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-linear-to-r from-surface-raised to-transparent" aria-hidden />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-linear-to-l from-surface-raised to-transparent" aria-hidden />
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
    <div className="md:hidden sticky top-0 z-10 border-b border-neutral-100 bg-surface-raised px-4 py-3">
      <Select
        id="settings-section"
        label="Section"
        value={activeId}
        options={GROUP_ORDER.flatMap((group) =>
          items
            .filter((i) => i.group === group)
            .map((i) => ({ value: i.id, label: `${i.label} · ${GROUP_LABEL[group]}` })),
        )}
        onChange={(e) => onSelect(e.target.value)}
      />
      <p className="sr-only" aria-live="polite">Showing {activeLabel}</p>
    </div>
  );
}
