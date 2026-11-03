import { Suspense } from 'react';
import Loading from './loading';
import JobCompletedWorkspace from './_components/JobCompletedWorkspace';


export default function JobCompletedPage() {
  // Search, job-date range and page live in the URL (useSearchParams), which
  // needs a Suspense boundary when the route is prerendered.
  return (
    <Suspense fallback={<Loading />}>
      <JobCompletedWorkspace />
    </Suspense>
  );
}
