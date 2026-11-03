import { Suspense } from 'react';
import Loading from './loading';
import CustomersWorkspace from './_components/CustomersWorkspace';

export default function CustomersPage() {
  // Search and page live in the URL (useSearchParams), which needs a
  // Suspense boundary when the route is prerendered.
  return (
    <Suspense fallback={<Loading />}>
      <CustomersWorkspace />
    </Suspense>
  );
}
