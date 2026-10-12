import { Suspense } from 'react';
import MaintenanceWorkspace from '@/components/maintenance/MaintenanceWorkspace';
import PageSkeleton, { SkeletonBlock } from '@/components/ui/PageSkeleton';

export default function MaintenancePage() {
  // The workspace keeps its view in the URL (useSearchParams), which needs a
  // Suspense boundary when the route is prerendered.
  return (
    <Suspense
      fallback={
        <PageSkeleton label="Loading preventive maintenance">
          <SkeletonBlock className="h-24" />
          <SkeletonBlock className="h-96" />
        </PageSkeleton>
      }
    >
      <MaintenanceWorkspace />
    </Suspense>
  );
}
