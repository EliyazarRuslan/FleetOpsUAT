'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import type { Role } from '@/types/auth';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import type { MeResponse } from '../../settings/_lib/types';
import DashboardFilters from './DashboardFilters';
import ManagementDashboard from './ManagementDashboard';
import TrafficRecoveryDashboard from './TrafficRecoveryDashboard';
import WorkshopDashboard from './WorkshopDashboard';
import AdminDashboard from './AdminDashboard';

interface DashboardTab {
  id: string;
  label: string;
  /** Catalog module backing this tab — the v2 source of truth. */
  module: string;
  /**
   * Legacy-mode fallback only. Under v2 the module grant decides, so an
   * admin-created custom role can finally be given a single tab.
   */
  legacyRoles: Role[];
  Component: () => React.ReactElement;
}

// Each tab maps to a UI component owned by another Module J agent, and to one
// catalog module so tabs can be granted individually.
const DASHBOARD_TABS: DashboardTab[] = [
  {
    id: 'management',
    label: 'Management',
    module: 'dashboards-management',
    legacyRoles: ['super_admin', 'branch_manager', 'finance'],
    Component: ManagementDashboard,
  },
  {
    id: 'traffic',
    label: 'Traffic & Recovery',
    module: 'dashboards-traffic',
    legacyRoles: ['super_admin', 'branch_manager', 'traffic_controller', 'rental_officer', 'recovery_team'],
    Component: TrafficRecoveryDashboard,
  },
  {
    id: 'workshop',
    label: 'Workshop',
    module: 'dashboards-workshop',
    legacyRoles: ['super_admin', 'branch_manager', 'workshop_staff', 'rental_officer', 'inspector'],
    Component: WorkshopDashboard,
  },
  {
    id: 'admin',
    label: 'Admin',
    module: 'dashboards-admin',
    legacyRoles: ['super_admin', 'branch_manager', 'finance'],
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

  // One hook per tab — hooks can't be called in a loop, and the tab list is
  // fixed. Each reads the shared ['me-permissions'] cache entry.
  const managementPerms = useModulePermissions('dashboards-management');
  const trafficPerms = useModulePermissions('dashboards-traffic');
  const workshopPerms = useModulePermissions('dashboards-workshop');
  const adminPerms = useModulePermissions('dashboards-admin');

  const canViewModule: Record<string, boolean> = useMemo(
    () => ({
      'dashboards-management': managementPerms.canView,
      'dashboards-traffic': trafficPerms.canView,
      'dashboards-workshop': workshopPerms.canView,
      'dashboards-admin': adminPerms.canView,
    }),
    [managementPerms.canView, trafficPerms.canView, workshopPerms.canView, adminPerms.canView],
  );

  // Policy mode from the same payload the hooks read (same query key, so this
  // shares their fetch). useModulePermissions deliberately hides mode — it
  // defaults canView to true — but the legacy role fallback needs to know
  // whether the grants are authoritative yet.
  const { data: permData } = useQuery<{ success: boolean; data?: { mode?: string } }>({
    queryKey: ['me-permissions'],
    queryFn: async () => {
      const res = await fetch('/api/me/permissions');
      if (!res.ok) throw new Error('Failed to load permissions');
      return res.json();
    },
    staleTime: 60_000,
  });
  const policyV2 = permData?.success === true && permData.data?.mode === 'v2';

  const visibleTabs = useMemo(() => {
    const roleSet = new Set(currentRoles);
    return DASHBOARD_TABS.filter((tab) => {
      if (!canViewModule[tab.module]) return false;
      // Under v2 the module grant is the whole answer, which is what lets a
      // custom role hold a single tab. Pre-flip, the hardcoded lists still
      // apply so nothing loosens.
      return policyV2 || tab.legacyRoles.some((r) => roleSet.has(r));
    });
  }, [currentRoles, canViewModule, policyV2]);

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
      <EmptyState
        title="No dashboards available"
        description="You don't have access to any dashboards."
      />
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
