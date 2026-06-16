'use client';

import { Suspense } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import DashboardsShell from './_components/DashboardsShell';

export default function DashboardsPage() {
  return (
    <div className="page-container-fluid animate-fade-in">
      <PageHeader
        eyebrow="Insights"
        title="Dashboards"
        description="Role-aware analytics across management, traffic, workshop, and admin views."
      />

      <div className="pt-4">
        {/* DashboardsShell reads ?tab= / filter params via useSearchParams,
            which must sit under a Suspense boundary in the App Router. */}
        <Suspense fallback={null}>
          <DashboardsShell />
        </Suspense>
      </div>
    </div>
  );
}
