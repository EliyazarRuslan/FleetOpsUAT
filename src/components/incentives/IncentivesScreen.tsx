'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { fmtMonth } from '@/lib/format/date';
import { monthSg } from '@/lib/sgTime';
import IncentivesExportMenu, { type ExportMenuItem } from './IncentivesExportMenu';
import TimesheetTab from './TimesheetTab';
import { incentivesHref, parseIncentivesLink } from './incentivesLink';
import { downloadTimesheetExport, useTimesheetData } from './time-record/timesheetApi';
import type { Timesheet } from './time-record/types';

const ALL_INCENTIVES_EXPORT = '/api/export/incentives';

function exportItems(ts: Timesheet | undefined, month: string): ExportMenuItem[] {
  return [
    {
      id: 'payroll',
      label: ts ? `Payroll Excel · ${ts.employee.name}, ${fmtMonth(month)}` : 'Payroll Excel (select an employee)',
      disabled: !ts,
      onSelect: () => {
        if (ts) void downloadTimesheetExport(ts.employee.mobileUserId, month, ts.employee.name);
      },
    },
    { id: 'all', label: 'All incentive records (Excel)', onSelect: () => window.location.assign(ALL_INCENTIVES_EXPORT) },
  ];
}

/**
 * /incentives — the Employee Monthly Time Record. Month and crew member are
 * read from the URL during render (deep links from the Management Dashboard:
 * `/incentives?tab=time-record&month=2026-10&crew=<mobileUserId>`), and the
 * pickers write back to it.
 */
export default function IncentivesScreen() {
  const router = useRouter();
  const link = parseIncentivesLink(useSearchParams());
  const month = link.month ?? monthSg();
  const data = useTimesheetData(month, link.crew);
  const { canDo } = useModulePermissions('incentives');
  const canExport = canDo('export');

  const go = (next: { month?: string; crew?: string | null }) =>
    router.replace(incentivesHref({ month: next.month ?? month, crew: next.crew === undefined ? link.crew : next.crew }), { scroll: false });

  return (
    <Page>
      <PageHeader
        title="Incentives"
        description="Employee monthly time record, fed by mobile detailing and recovery reports"
        actions={
          <>
            <Link
              href={`/management-dashboard?tab=incentives&month=${month}`}
              className="interactive rounded-sm text-sm font-medium text-charcoal underline-offset-2 hover:text-[var(--color-primary-accessible)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
            >
              Open Management Dashboard
            </Link>
            <IncentivesExportMenu
              items={exportItems(data.ts, month)}
              disabled={!canExport}
              title={canExport ? undefined : 'Not permitted for your role'}
            />
          </>
        }
      />
      <TimesheetTab
        data={data}
        month={month}
        canEdit={canDo('timesheet-edit')}
        onMonthChange={(m) => go({ month: m })}
        onEmployeeChange={(id) => go({ crew: id })}
      />
    </Page>
  );
}
