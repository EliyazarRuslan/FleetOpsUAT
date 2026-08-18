'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';

import type { MeResponse } from './_lib/types';
import UsersSection from './_components/UsersSection';
import CcrSrtSection from './_components/CcrSrtSection';
import AccessControlSection from './_components/access-control/AccessControlSection';
import SystemSection from './_components/SystemSection';
import DataSyncSection from './_components/DataSyncSection';
import SyncStatusSection from './_components/SyncStatusSection';
import CceUsersSection from './_components/CceUsersSection';
import SalespersonsSection from './_components/SalespersonsSection';
import ApprovalsSection from './_components/ApprovalsSection';
import WorkflowsSection from './_components/workflows/WorkflowsSection';
import IncentiveRulesSection from './_components/IncentiveRulesSection';
import IncentiveTypesSection from './_components/IncentiveTypesSection';
import AuditLogSection from './_components/AuditLogSection';
import ActiveSessionsSection from './_components/ActiveSessionsSection';
import EmailSettingsSection from './_components/EmailSettingsSection';
import VendorsSection from './_components/VendorsSection';
import CronSettingsSection from './_components/CronSettingsSection';
import JobTypesSection from './_components/JobTypesSection';
import WorkshopsSection from './_components/WorkshopsSection';

interface SettingsNavItem {
  id: string;
  label: string;
  icon: string;
  /** If set, the item is only shown when the current user has this role. */
  role?: string;
  /** Sidebar group — People & Access / Operations / System. */
  group: SettingsGroup;
}

type SettingsGroup = 'people' | 'operations' | 'system';

const GROUP_LABEL: Record<SettingsGroup, string> = {
  people: 'People & Access',
  operations: 'Operations',
  system: 'System',
};

const GROUP_ORDER: SettingsGroup[] = ['people', 'operations', 'system'];

/** Section ids that folded into Access Control — kept so existing deep links
 *  ("module-access", "field-permissions") still land somewhere sensible. */
const SECTION_ALIASES: Record<string, string> = {
  'module-access': 'access-control',
  'field-permissions': 'access-control',
};

const SETTINGS_NAV: SettingsNavItem[] = [
  { id: 'users', label: 'Users', icon: 'M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z', group: 'people' },
  { id: 'ccr-srt', label: 'CCR/SRT', icon: 'M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3', group: 'people' },
  { id: 'cce', label: 'CCE', icon: 'M2.25 8.25l9.546-3.182a.75.75 0 01.474 0L21.75 8.25M4.5 9v9.75A1.5 1.5 0 006 20.25h12a1.5 1.5 0 001.5-1.5V9M9.75 21V12.75h4.5V21', group: 'people' },
  { id: 'salespersons', label: 'Salespersons', icon: 'M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z', role: 'super_admin', group: 'people' },
  { id: 'access-control', label: 'Access Control', icon: 'M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z', group: 'people' },
  { id: 'active-sessions', label: 'Active Sessions', icon: 'M8.288 15.038a5.25 5.25 0 017.424 0M5.106 11.856c3.807-3.808 9.98-3.808 13.788 0M1.924 8.674c5.565-5.565 14.587-5.565 20.152 0M12.53 18.22l-.53.53-.53-.53a.75.75 0 011.06 0z', role: 'super_admin', group: 'people' },
  { id: 'job-types', label: 'Job Types', icon: 'M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 009.568 3z', role: 'super_admin', group: 'operations' },
  { id: 'workshops', label: 'Workshops', icon: 'M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085', role: 'super_admin', group: 'operations' },
  { id: 'approvals', label: 'Approvals', icon: 'M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z', role: 'super_admin', group: 'operations' },
  { id: 'workflows', label: 'Workflows', icon: 'M3.75 3v11.25A2.25 2.25 0 006 16.5h2.25M3.75 3h-1.5m1.5 0h16.5m0 0h1.5m-1.5 0v11.25A2.25 2.25 0 0118 16.5h-2.25m-7.5 0h7.5m-7.5 0l-1 3m8.5-3l1 3m0 0l.5 1.5m-.5-1.5h-9.5m0 0l-.5 1.5M9 11.25v1.5M12 9v3.75m3-6v6', role: 'super_admin', group: 'operations' },
  { id: 'incentive-rules', label: 'Incentive Rules', icon: 'M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0zM9.75 9.75a2.25 2.25 0 104.5 0 2.25 2.25 0 00-4.5 0z', role: 'super_admin', group: 'operations' },
  { id: 'incentive-types', label: 'Incentive Types', icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z', role: 'super_admin', group: 'operations' },
  { id: 'vendors', label: 'Vendors', icon: 'M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z', role: 'super_admin', group: 'operations' },
  { id: 'data-sync', label: 'Data Sync', icon: 'M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182', group: 'system' },
  { id: 'scheduled-jobs', label: 'Scheduled Jobs', icon: 'M12 6v6l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z', role: 'super_admin', group: 'system' },
  { id: 'email', label: 'Email Settings', icon: 'M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75', role: 'super_admin', group: 'system' },
  { id: 'audit-log', label: 'Audit Log', icon: 'M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z', group: 'system' },
  { id: 'system', label: 'System Info', icon: 'M11.42 15.17l-5.384-3.1A2 2 0 003 14.07V17a2 2 0 002 2h14a2 2 0 002-2v-2.93a2 2 0 00-3.036-2l-5.384 3.1a2 2 0 01-2.16 0z', group: 'system' },
];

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
      <div className="hidden md:block px-4 sm:px-6 pt-6 pb-4 border-b border-neutral-100 bg-white">
        <PageHeader
          eyebrow="Settings"
          title="Workspace configuration"
          description="Manage users, roles, rosters, and integrations that power the Command Center."
        />
      </div>

      <div className="flex flex-col lg:flex-row lg:gap-0 min-h-0">
      {/* Desktop sidebar — lg+ */}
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
              value={navFilter}
              onChange={(e) => setNavFilter(e.target.value)}
              className="h-8 w-full rounded-lg border border-neutral-200 bg-white pl-8 pr-2 text-xs text-charcoal placeholder:text-neutral-400 focus:border-charcoal focus:outline-none"
            />
          </div>
        </div>
        <div className="space-y-5 px-2">
          {filteredNav.length === 0 && (
            <p className="px-3 text-xs italic text-neutral-400">No setting matches “{navFilter.trim()}”.</p>
          )}
          {GROUP_ORDER.map((group) => {
            const groupItems = filteredNav.filter((i) => i.group === group);
            if (groupItems.length === 0) return null;
            return (
              <div key={group}>
                <p className="label-eyebrow mb-1.5 px-3 text-[var(--color-primary-dark)]">
                  {GROUP_LABEL[group]}
                </p>
                <div className="space-y-0.5">
                  {groupItems.map((item) => {
                    const isActive = section === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveSection(item.id)}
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

      {/* Tablet (md–lg) — horizontal snap-scroll tab bar with edge fade */}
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
            {visibleNav.map((item) => {
              const isActive = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveSection(item.id)}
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

      {/* Mobile (<md) — dropdown selector */}
      <div className="md:hidden sticky top-0 z-10 border-b border-neutral-100 bg-white px-4 py-3">
        <label htmlFor="settings-section" className="label-th block mb-1">Section</label>
        <div className="relative">
          <select
            id="settings-section"
            value={section}
            onChange={(e) => setActiveSection(e.target.value)}
            className="w-full appearance-none rounded-lg border border-neutral-200 bg-white px-3 py-2.5 pr-9 text-sm font-medium text-charcoal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
          >
            {GROUP_ORDER.map((group) => {
              const groupItems = visibleNav.filter((i) => i.group === group);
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
        <p className="sr-only" aria-live="polite">Showing {activeItem.label}</p>
      </div>

      {/* Content area */}
      <div className="flex-1 min-w-0 p-4 sm:p-6 lg:pt-6 lg:overflow-y-auto">
        {section === 'users' && <UsersSection />}
        {section === 'ccr-srt' && <CcrSrtSection />}
        {section === 'access-control' && <AccessControlSection />}
        {section === 'system' && <SystemSection />}
        {section === 'data-sync' && (
          <div className="space-y-6">
            <DataSyncSection />
            <SyncStatusSection />
          </div>
        )}
{section === 'cce' && <CceUsersSection />}
        {section === 'salespersons' && currentRoles.includes('super_admin') && <SalespersonsSection />}
        {section === 'job-types' && currentRoles.includes('super_admin') && <JobTypesSection />}
        {section === 'workshops' && currentRoles.includes('super_admin') && <WorkshopsSection />}
        {section === 'approvals' && currentRoles.includes('super_admin') && <ApprovalsSection />}
        {section === 'workflows' && currentRoles.includes('super_admin') && <WorkflowsSection />}
        {section === 'incentive-rules' && currentRoles.includes('super_admin') && <IncentiveRulesSection />}
        {section === 'incentive-types' && currentRoles.includes('super_admin') && <IncentiveTypesSection />}
        {section === 'active-sessions' && currentRoles.includes('super_admin') && <ActiveSessionsSection />}
        {section === 'audit-log' && <AuditLogSection />}
        {section === 'email' && currentRoles.includes('super_admin') && <EmailSettingsSection />}
        {section === 'vendors' && currentRoles.includes('super_admin') && <VendorsSection />}
        {section === 'scheduled-jobs' && currentRoles.includes('super_admin') && <CronSettingsSection />}
      </div>
      </div>
    </div>
  );
}
