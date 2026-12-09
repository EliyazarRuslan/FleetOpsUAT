'use client';

import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { PUBLIC_HOLIDAYS_MODULE } from '@/lib/publicHolidays';
import PublicHolidaysPanel from './_components/PublicHolidaysPanel';

/** Admin → Public Holidays — the company-wide public holiday calendar. */
export default function PublicHolidaysPage() {
  const permissions = useModulePermissions(PUBLIC_HOLIDAYS_MODULE);
  return (
    <Page>
      <PageHeader title="Public Holidays" description="The company-wide public holiday calendar that the rest of FleetOps refers to." />
      <PublicHolidaysPanel canEdit={permissions.canDo('edit')} />
    </Page>
  );
}
