'use client';

import { Suspense } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import UtilizationDashboard from './_components/UtilizationDashboard';

export default function UtilizationPage() {
  return (
    <div className="page-container-fluid animate-fade-in">
      <PageHeader
        eyebrow="Admin"
        title="Vehicle Utilization Report"
        description="MX daily utilization reconciled per-vehicle with FleetOps replacement covers."
      />
      <div className="pt-4">
        <Suspense fallback={null}>
          <UtilizationDashboard />
        </Suspense>
      </div>
    </div>
  );
}
