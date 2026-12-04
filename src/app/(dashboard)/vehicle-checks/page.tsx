'use client';

import { useCallback, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { damageBillingEnabledInBrowserBundle } from '@/lib/damageBilling/flag';
import AssessmentSection from './_components/assessment/AssessmentSection';
import ChecksFilterBar from './_components/ChecksFilterBar';
import ChecksResults from './_components/ChecksResults';
import CheckDrawer from './_components/CheckDrawer';
import { filtersFromParams, pageHref, selectedIdFromParams, type ChecksFilters } from './_lib/urlState';

/**
 * Vehicle checks — every check-out, check-in and checklist a CCR captured on a
 * voucher, searchable by plate, agreement, date and type. Filters and the open
 * check live in the URL, so `/vehicle-checks?id=…` (the Vehicle History link)
 * opens straight into the drawer.
 */
export default function VehicleChecksPage() {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.push needs `this` bound
  const router = useRouter();
  const permissions = useModulePermissions('vehicle-checks');

  const filters = useMemo(() => filtersFromParams(searchParams), [searchParams]);
  const selectedId = selectedIdFromParams(searchParams);

  const go = useCallback(
    (next: ChecksFilters, id: string | null) => router.push(pageHref(next, id), { scroll: false }),
    [router],
  );

  const checks = (
    <>
      <ChecksFilterBar value={filters} onChange={(next) => go({ ...next, page: 1 }, null)} />
      <ChecksResults
        filters={filters}
        selectedId={selectedId}
        onPage={(page) => go({ ...filters, page }, null)}
        onOpen={(id) => go(filters, id)}
      />
      <CheckDrawer id={selectedId} onClose={() => go(filters, null)} onOpenCheck={(id) => go(filters, id)} />
    </>
  );

  if (permissions.loaded && !permissions.canView) {
    return (
      <Page layout="flat">
        <PageHeader title="Vehicle checks" />
        <EmptyState tone="error" title="You can't view vehicle checks" description="Ask an admin for the Vehicle Checks module permission." />
      </Page>
    );
  }

  return (
    <Page layout="flat">
      <PageHeader
        title="Vehicle checks"
        description="Check-outs, check-ins and checklists captured on vehicle vouchers — damage, readings and the signed record."
      />
      {damageBillingEnabledInBrowserBundle() ? <AssessmentSection checks={checks} permissions={permissions} /> : checks}
    </Page>
  );
}
