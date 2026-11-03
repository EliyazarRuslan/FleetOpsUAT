'use client';

import { Suspense } from 'react';
import WorkshopWorkspace from './_components/WorkshopWorkspace';
import Loading from './loading';

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function WorkshopPage() {
  // useSearchParams (list filters live in the URL) needs a Suspense boundary when prerendered.
  return (
    <Suspense fallback={<Loading />}>
      <WorkshopWorkspace />
    </Suspense>
  );
}
