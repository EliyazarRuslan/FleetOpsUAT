'use client';

import { useQuery } from '@tanstack/react-query';
import { Suspense, useCallback, useMemo, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import { useUrlState } from '@/hooks/useUrlState';
import Loading from './loading';

import type { MeResponse } from './_lib/types';
import { SECTION_ALIASES, SETTINGS_NAV } from './_components/settingsNav';
import {
  SettingsMobileSelect,
  SettingsSidebarNav,
  SettingsTabRail,
} from './_components/SettingsNavChrome';
import SettingsSectionPane from './_components/SettingsSectionPane';
import { SettingsNavContext, hasUnsavedSettingsChanges } from './_lib/settingsNavigation';

const DEFAULT_SECTION = 'users';

/** `?section=` → a known section id (aliases resolved); unknown ids fall back to Users. */
function sectionFromUrl(raw: string | null): string {
  const resolved = raw ? SECTION_ALIASES[raw] ?? raw : DEFAULT_SECTION;
  return SETTINGS_NAV.some((item) => item.id === resolved) ? resolved : DEFAULT_SECTION;
}

export default function SettingsPage() {
  // The section (and a section's own filters, e.g. Audit Log) live in the URL;
  // useSearchParams needs a Suspense boundary when the route is prerendered.
  return (
    <Suspense fallback={<Loading />}>
      <SettingsScreen />
    </Suspense>
  );
}

function SettingsScreen() {
  // /settings?section=audit-log opens that pane; picking a section writes it
  // back and drops the previous pane's filters.
  const { params, resetParams } = useUrlState();
  const section = sectionFromUrl(params.get('section'));
  const openSection = useCallback((id: string) => resetParams({ section: id }), [resetParams]);
  // A section switch unmounts the pane, so staged edits would vanish silently.
  const [pendingSection, setPendingSection] = useState<string | null>(null);
  const selectSection = useCallback((id: string) => {
    if (id !== section && hasUnsavedSettingsChanges()) setPendingSection(id);
    else if (id !== section) openSection(id);
  }, [section, openSection]);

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
    <Page>
      <PageHeader
        title="Settings"
        description="Manage users, roles, rosters, and integrations that power the Command Center."
      />

      <div className="flex flex-col lg:flex-row lg:gap-0 min-h-0">
        {/* Desktop sidebar — lg+ */}
        <SettingsSidebarNav
          items={filteredNav}
          activeId={section}
          onSelect={selectSection}
          filter={navFilter}
          onFilterChange={setNavFilter}
        />

        {/* Tablet (md–lg) — horizontal snap-scroll tab bar with edge fade */}
        <SettingsTabRail items={visibleNav} activeId={section} onSelect={selectSection} />

        {/* Mobile (<md) — dropdown selector */}
        <SettingsMobileSelect
          items={visibleNav}
          activeId={section}
          activeLabel={activeItem.label}
          onSelect={selectSection}
        />

        {/* Content area */}
        <div className="flex-1 min-w-0 p-4 sm:p-6 lg:pt-6 lg:overflow-y-auto">
          <SettingsNavContext.Provider value={selectSection}>
            <SettingsSectionPane section={section} roles={currentRoles} />
          </SettingsNavContext.Provider>
        </div>
      </div>

      <ConfirmDialog
        open={pendingSection !== null}
        onClose={() => setPendingSection(null)}
        onConfirm={() => {
          if (pendingSection) openSection(pendingSection);
          setPendingSection(null);
        }}
        variant="warning"
        title="Leave without saving?"
        description="This section has unsaved changes. Leaving now discards them."
        confirmLabel="Discard changes"
        cancelLabel="Stay"
      />
    </Page>
  );
}
