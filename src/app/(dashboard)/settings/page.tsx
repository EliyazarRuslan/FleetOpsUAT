'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';

import type { MeResponse } from './_lib/types';
import { SECTION_ALIASES, SETTINGS_NAV } from './_components/settingsNav';
import {
  SettingsMobileSelect,
  SettingsSidebarNav,
  SettingsTabRail,
} from './_components/SettingsNavChrome';
import SettingsSectionPane from './_components/SettingsSectionPane';

export default function SettingsPage() {
  const [activeSection, setActiveSection] = useState('users');
  const section = SECTION_ALIASES[activeSection] ?? activeSection;

  // Deep link: /settings?section=audit-log opens that pane (Audit Log filter
  // links rely on this). One-time URL read on mount, same pattern as the
  // close-rentals deep-link effect; unknown ids fall back to Users.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('section');
    if (!wanted) return;
    const resolved = SECTION_ALIASES[wanted] ?? wanted;
    if (SETTINGS_NAV.some((item) => item.id === resolved)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time deep-link restore from the URL on mount
      setActiveSection(resolved);
    }
  }, []);

  // Read the current user's role once at the top level so nav items with a
  // `role` restriction (e.g. Salespersons → super_admin) can be filtered out
  // for lower-privilege users. The whole /settings route is already super_admin
  // only in the proxy, but this keeps the UI honest if that ever relaxes.
  const { data: meData } = useQuery<MeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Not authenticated');
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });
  // Memoized so the fallback expressions don't mint a new array every render
  // and invalidate the visibleNav useMemo below.
  const currentRoles: string[] = useMemo(
    () => meData?.data?.roles ?? (meData?.data?.role ? [meData.data.role] : []),
    [meData],
  );

  // Sidebar filter — narrows the section list by label ("find a setting").
  const [navFilter, setNavFilter] = useState('');
  const visibleNav = useMemo(
    () => SETTINGS_NAV.filter((item) => !item.role || currentRoles.includes(item.role)),
    [currentRoles],
  );
  const filteredNav = useMemo(() => {
    const q = navFilter.trim().toLowerCase();
    if (!q) return visibleNav;
    return visibleNav.filter((item) => item.label.toLowerCase().includes(q));
  }, [visibleNav, navFilter]);
  const activeItem =
    visibleNav.find((i) => i.id === section) ?? visibleNav[0] ?? SETTINGS_NAV[0];

  return (
    <div className="flex flex-col min-h-0 animate-fade-in">
      {/* Page-level frame — sits above the sidebar split so Settings reads as
          a configuration surface, not a stack of unrelated tables. Hidden on
          mobile where the sticky dropdown carries identity. */}
      <div className="hidden md:block px-4 sm:px-6 pt-6 pb-4 border-b border-neutral-100 bg-surface-raised">
        <PageHeader
          eyebrow="Settings"
          title="Workspace configuration"
          description="Manage users, roles, rosters, and integrations that power the Command Center."
        />
      </div>

      <div className="flex flex-col lg:flex-row lg:gap-0 min-h-0">
        {/* Desktop sidebar — lg+ */}
        <SettingsSidebarNav
          items={filteredNav}
          activeId={section}
          onSelect={setActiveSection}
          filter={navFilter}
          onFilterChange={setNavFilter}
        />

        {/* Tablet (md–lg) — horizontal snap-scroll tab bar with edge fade */}
        <SettingsTabRail items={visibleNav} activeId={section} onSelect={setActiveSection} />

        {/* Mobile (<md) — dropdown selector */}
        <SettingsMobileSelect
          items={visibleNav}
          activeId={section}
          activeLabel={activeItem.label}
          onSelect={setActiveSection}
        />

        {/* Content area */}
        <div className="flex-1 min-w-0 p-4 sm:p-6 lg:pt-6 lg:overflow-y-auto">
          <SettingsSectionPane section={section} roles={currentRoles} />
        </div>
      </div>
    </div>
  );
}
