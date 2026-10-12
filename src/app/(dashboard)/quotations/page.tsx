'use client';

import { Suspense } from 'react';
import QuotationsWorkspace from './_components/QuotationsWorkspace';
import Loading from './loading';

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function QuotationsPage() {
  // useSearchParams (status filter and page live in the URL) needs a Suspense boundary when prerendered.
  return (
    <Suspense fallback={<Loading />}>
      <QuotationsWorkspace />
    </Suspense>
  );
}
