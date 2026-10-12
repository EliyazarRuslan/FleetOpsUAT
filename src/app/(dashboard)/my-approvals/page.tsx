import { Suspense } from 'react';
import Page from '@/components/ui/Page';
import MyApprovalsWorkspace from './_components/MyApprovalsWorkspace';
import { ApprovalsSkeleton } from './_components/PendingApprovals';

export default function MyApprovalsPage() {
  // The active tab lives in the URL (useSearchParams), which needs a
  // Suspense boundary when the route is prerendered.
  return (
    <Suspense
      fallback={
        <Page>
          <ApprovalsSkeleton />
        </Page>
      }
    >
      <MyApprovalsWorkspace />
    </Suspense>
  );
}
