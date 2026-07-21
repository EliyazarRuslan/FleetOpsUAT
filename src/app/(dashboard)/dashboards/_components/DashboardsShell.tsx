'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Role } from '@/types/auth';
import type { MeResponse } from '../../settings/_lib/types';
import DashboardFilters from './DashboardFilters';
import ManagementDashboard from './ManagementDashboard';
import TrafficRecoveryDashboard from './TrafficRecoveryDashboard';
import WorkshopDashboard from './WorkshopDashboard';
import AdminDashboard from './AdminDashboard';

interface DashboardTab {
  id: string;
  label: string;
  roles: Role[];
  Component: () => React.ReactElement;
}

// Each tab maps to a UI component owned by another Module J agent; visibility is
// gated by role so a controller never sees the finance-only Admin tab, etc.
const DASHBOARD_TABS: DashboardTab[] = [
  {
    id: 'management',
    label: 'Management',
    roles: ['super_admin', 'branch_manager', 'finance'],
    Component: ManagementDashboard,
  },
  {
    id: 'traffic',
    label: 'Traffic & Recovery',
    roles: ['super_admin', 'branch_manager', 'traffic_controller', 'rental_officer', 'recovery_team'],
    Component: TrafficRecoveryDashboard,
  },
  {
    id: 'workshop',
    label: 'Workshop',
    roles: ['super_admin', 'branch_manager', 'workshop_staff', 'rental_officer', 'inspector'],
    Component: WorkshopDashboard,
  },
  {
    id: 'admin',
    label: 'Admin',
    roles: ['super_admin', 'branch_manager', 'finance'],
    Component: AdminDashboard,
  },
];

export default function DashboardsShell() {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.replace needs `this` bound
  const router = useRouter();

  // Read the current user's roles, matching settings/page.tsx (same query key so
  // the cache is shared across the app).
  const { data: meData } = useQuery<MeResponse>({
    queryKey: ['auth-me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
  });

  const currentRoles: string[] = useMemo(
    () => meData?.data?.roles ?? (meData?.data?.role ? [meData.data.role] : []),
    [meData],
  );

  const visibleTabs = useMemo(() => {
    const roleSet = new Set(currentRoles);
    return DASHBOARD_TABS.filter((tab) => tab.roles.some((r) => roleSet.has(r)));
  }, [currentRoles]);

  const tabParam = searchParams.get('tab');
  const activeTab =
    visibleTabs.find((t) => t.id === tabParam) ?? visibleTabs[0] ?? undefined;

  const handleTabChange = (id: string) => {
    if (id === activeTab?.id) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', id);
    router.replace(`?${params.toString()}`, { scroll: false });
  };

  if (visibleTabs.length === 0) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center text-sm text-neutral-500">
        You don&apos;t have access to any dashboards.
      </div>
    );
  }

  const ActiveComponent = activeTab?.Component;

  return (
    <div className="flex flex-col gap-4">
      {/* Editorial pill tab bar */}
      <div
        role="tablist"
        aria-label="Dashboards"
        className="flex flex-wrap gap-1.5 border-b border-neutral-100 pb-3"
      >
        {visibleTabs.map((tab) => {
          const isActive = activeTab?.id === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls="dashboard-panel"
              onClick={() => handleTabChange(tab.id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
                isActive
                  ? 'bg-charcoal text-white shadow-sm'
                  : 'bg-neutral-50 text-neutral-500 hover:bg-neutral-100 hover:text-charcoal'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <DashboardFilters>
        <div id="dashboard-panel" role="tabpanel" aria-label={activeTab?.label}>
          {ActiveComponent ? <ActiveComponent /> : null}
        </div>
      </DashboardFilters>
    </div>
  );
}
