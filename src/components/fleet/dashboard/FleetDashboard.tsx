'use client';

import { useQuery } from '@tanstack/react-query';
import Spinner from '@/components/ui/spinner';
import { EMPTY_WORKLISTS, fleetUtilization } from './fleetDashboard.helpers';
import {
  AccidentSummarySection,
  AccountabilitySection,
  CompositionSection,
  FleetHealthBand,
  WorklistsSection,
} from './FleetDashboardSections';
import type { DashboardData } from './types';

export default function FleetDashboard() {
  const { data, isLoading, isError } = useQuery<{ success: boolean; data: DashboardData }>({
    queryKey: ['fleet-dashboard'],
    queryFn: async () => {
      const res = await fetch('/api/fleet/dashboard');
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    refetchInterval: 30_000,
  });

  if (isLoading) return (
    <div className="flex items-center justify-center py-20">
      <Spinner size="md" />
    </div>
  );

  if (isError || !data?.data) return (
    <div className="p-8 text-center text-sm text-[var(--status-danger-fg)]">Failed to load fleet dashboard</div>
  );

  const d = data.data;
  const { kpis, charts } = d;
  const wl = d.worklists ?? EMPTY_WORKLISTS;

  const actionTotal = kpis.servicing.overdue + kpis.recalls.unbooked + kpis.avp.overdue + kpis.lta.overdue;
  const { assigned, idle, utilPct } = fleetUtilization(d);

  return (
    <div className="space-y-8 bg-[var(--color-muted-bg)] p-4 md:p-6">
      <FleetHealthBand
        totalVehicles={d.totalVehicles}
        assigned={assigned}
        idle={idle}
        utilPct={utilPct}
        actionTotal={actionTotal}
        accidents={kpis.accidents}
      />
      <WorklistsSection kpis={kpis} wl={wl} />
      <AccountabilitySection kpis={kpis} cceWorkload={charts.cceWorkload} />
      <CompositionSection charts={charts} />
      <AccidentSummarySection accidents={kpis.accidents} />
    </div>
  );
}
