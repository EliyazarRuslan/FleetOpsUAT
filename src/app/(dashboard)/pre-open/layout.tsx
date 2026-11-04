import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { preopenQcEnabled } from '@/lib/preopen/flag';

/**
 * Pre-open QC (spec 2026-11-02 §5–§6). Flag off: the surface does not exist
 * (the APIs answer 404 too). The tab and the open check live in the URL;
 * useSearchParams needs a Suspense boundary (same pattern as vehicle-checks).
 */
export default function PreopenLayout({ children }: { children: React.ReactNode }) {
  if (!preopenQcEnabled()) notFound();
  return <Suspense fallback={null}>{children}</Suspense>;
}
