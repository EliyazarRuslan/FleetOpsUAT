'use client';

import PageHeader from '@/components/ui/PageHeader';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { PUBLIC_HOLIDAYS_MODULE } from '@/lib/publicHolidays';
import PublicHolidaysPanel from './_components/PublicHolidaysPanel';

/** Admin → Public Holidays — the company-wide public holiday calendar. */
export default function PublicHolidaysPage() {
  const permissions = useModulePermissions(PUBLIC_HOLIDAYS_MODULE);
  return (
    <div className="readable-scope space-y-5 animate-fade-in">
      <PageHeader eyebrow="Admin" title="Public Holidays" description="The company-wide public holiday calendar that the rest of FleetOps refers to." />
      <PublicHolidaysPanel canEdit={permissions.canDo('edit')} />
    </div>
  );
}
