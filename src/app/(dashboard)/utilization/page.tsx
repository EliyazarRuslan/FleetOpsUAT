'use client';

import { Suspense } from 'react';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import UtilizationDashboard from './_components/UtilizationDashboard';

export default function UtilizationPage() {
  return (
    <Page layout="flat">
      <PageHeader
        title="Vehicle Utilization"
        description="MX daily utilization reconciled per vehicle with FleetOps replacement covers."
      />
      <Suspense fallback={null}>
        <UtilizationDashboard />
      </Suspense>
    </Page>
  );
}
