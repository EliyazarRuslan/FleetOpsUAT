'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { TAB_MODULES } from '@/lib/managementDashboard/types';
import { monthSg } from '@/lib/sgTime';
import { DASH_TABS, buildDashUrl, readDashState, type DashState, type DashTabDef } from './_lib/dashUrl';
import { useDashQuery } from './_lib/useDashQuery';
import DashFilterBar from './_components/DashFilterBar';
import DashTabStrip from './_components/DashTabStrip';
import ExportMenu from './_components/ExportMenu';
import TabBody from './_components/TabBody';
import TvButton from './_components/TvButton';
import TvMode from './_components/TvMode';

/** The tab the URL asked for, or the first one this user may see. */
function pickTab(state: DashState, visible: readonly DashTabDef[]): DashState {
  if (visible.length === 0 || visible.some((t) => t.key === state.tab)) return state;
  return { ...state, tab: visible[0].key };
}

function ManagementDashboardInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [currentMonth] = useState(() => monthSg());

  // Fixed hook list — one per catalog module, so the order never varies.
  const jobsPerms = useModulePermissions(TAB_MODULES.jobs);
  const ccePerms = useModulePermissions(TAB_MODULES.cce);
  const incentivesPerms = useModulePermissions(TAB_MODULES.incentives);
  const crewPerms = useModulePermissions(TAB_MODULES.crew);
  const canView = { jobs: jobsPerms.canView, cce: ccePerms.canView, incentives: incentivesPerms.canView, crew: crewPerms.canView };
  const canExport = {
    jobs: jobsPerms.canDo('export'),
    cce: ccePerms.canDo('export'),
    incentives: incentivesPerms.canDo('export'),
    crew: crewPerms.canDo('export'),
  };

  const visibleTabs = DASH_TABS.filter((tab) => canView[tab.key]);
  const state = pickTab(readDashState((key) => searchParams.get(key), currentMonth), visibleTabs);
  const active = useDashQuery<unknown>(state.tab, state, visibleTabs.length > 0);

  const go = (patch: Partial<DashState>) => router.replace(buildDashUrl({ ...state, ...patch }));

  if (visibleTabs.length === 0) {
    return (
      <div className="space-y-4 animate-fade-in page-container-fluid">
        <PageHeader eyebrow="Operations" title="Management Dashboard" />
        <EmptyState title="No dashboard sections granted" description="Ask an administrator for access to a Management Dashboard section." />
      </div>
    );
  }

  if (state.tv) {
    return (
      <TvMode
        tabs={visibleTabs.map((tab) => ({ key: tab.key, label: tab.label }))}
        render={(tab) => <TabBody tab={tab} state={state} />}
        onExit={() => go({ tv: false })}
      />
    );
  }

  return (
    <div className="space-y-4 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Operations"
        title="Management Dashboard"
        description={visibleTabs.find((tab) => tab.key === state.tab)?.description}
        actions={<><ExportMenu tab={state.tab} state={state} canExport={canExport[state.tab]} /><TvButton state={state} /></>}
      />
      <DashTabStrip tabs={visibleTabs} tab={state.tab} onChange={(tab) => go({ tab })} />
      <DashFilterBar state={state} onChange={go} updatedAt={active.dataUpdatedAt} fetching={active.isFetching} />
      <TabBody tab={state.tab} state={state} />
    </div>
  );
}

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function ManagementDashboardPage() {
  return (
    <Suspense fallback={null}>
      <ManagementDashboardInner />
    </Suspense>
  );
}
