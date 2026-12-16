import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import { preopenSurfaceOn } from '@/server/preopen/surface';

/**
 * Pre-open QC (spec 2026-11-02 §5–§6). Flag off, or the schema not applied
 * yet: the surface does not exist (the APIs answer 404 too; HARD RULE 4). The
 * flag is read first, so with it off the 404 is static and nothing is probed;
 * with it on, the schema probe waits for a request (never at build time). The
 * tab and the open check live in the URL; useSearchParams needs a Suspense
 * boundary (same pattern as vehicle-checks).
 */
export default async function PreopenLayout({ children }: { children: React.ReactNode }) {
  if (!preopenQcEnabled()) notFound();
  await connection();
  // The isolated visual harness has no database. Stub only this layout's schema
  // check in development. Production and every API still require the real schema.
  const fixture = process.env.NODE_ENV === 'development' && process.env.FLEETOPS_VISUAL_FIXTURES === '1';
  if (!fixture && !(await preopenSurfaceOn())) notFound();
  return <Suspense fallback={null}>{children}</Suspense>;
}
