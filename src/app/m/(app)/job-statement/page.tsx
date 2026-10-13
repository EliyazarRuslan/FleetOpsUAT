'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import StatTile from '@/components/mobile/StatTile';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { periodContains, periodFor, periodLabel, shiftPeriod, todaySg, type Scope } from './_lib/period';
import { sgd, type Statement } from './_lib/types';
import { PeriodNav, ScopeTabs } from './_components/StatementControls';
import AllowanceChart from './_components/AllowanceChart';
import StatementDayList from './_components/StatementDayList';

const EMPTY_COPY: Record<Scope, { title: string; description: string }> = {
  month: {
    title: 'No claims this month',
    description: 'When you submit a job with a trip allowance or major job claim, it appears here automatically.',
  },
  week: {
    title: 'No claims this week',
    description: 'Jobs you complete this week appear here, under the day you did them.',
  },
  day: {
    title: 'No claims on this day',
    description: 'Jobs you complete on this day appear here as soon as they are submitted.',
  },
};

function StatementBody({ data, scope, period, today }: { data: Statement; scope: Scope; period: ReturnType<typeof periodFor>; today: string }) {
  return (
    <>
      {/* Period totals (rejected claims excluded) */}
      <div className="grid grid-cols-2 gap-2.5">
        <StatTile label="Jobs" value={data.totals.jobs} />
        <StatTile label="Total Allowance" value={sgd(data.totals.tripAllowance)} />
        <StatTile label="Major Job Claims" value={sgd(data.totals.majorClaims)} />
        <StatTile label="Expenses Declared" value={sgd(data.totals.expenses)} />
      </div>

      {/* Incentive performance — one bar per day; a single-day view has
          nothing to compare, so the chart only rides month/week. */}
      {scope !== 'day' && <AllowanceChart rows={data.rows} scope={scope} period={period} />}

      <StatementDayList rows={data.rows} today={today} grouped={scope !== 'day'} />
    </>
  );
}

/**
 * Job Statement — the signed-in CCR/SRT's allowance statement, filterable by
 * month, week or day. Every scope buckets a job by the day the work was done
 * (the timesheet's day key), not the planner's job date — a job planned for
 * Friday but finished today shows under Today in all three tabs.
 * Data comes from the same fc_runner_submissions rows Finance approves in
 * Incentives, plus the SRT's breakdown claims.
 */
export default function JobStatementPage() {
  const [scope, setScope] = useState<Scope>('month');
  const [anchor, setAnchor] = useState(todaySg);

  const today = todaySg();
  const period = periodFor(scope, anchor);

  const { data, isLoading, error } = useQuery<Statement>({
    queryKey: ['mobile-job-statement', period.from, period.to],
    queryFn: () => mobileApi.get<Statement>(`/api/mobile/job-statement?from=${period.from}&to=${period.to}`),
    // A crew member opens this right after finishing a job — always re-read
    // on open instead of serving a cached period from before the submit.
    staleTime: 0,
    refetchOnMount: 'always',
  });

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <MobileHeader title="Job Statement" />

      <div className="flex-1 space-y-4 p-4 pb-8">
        <ScopeTabs
          scope={scope}
          onScope={(next) => {
            // Re-anchor to today so switching scope always lands on the
            // current period, not a stale month-old anchor.
            setScope(next);
            setAnchor(todaySg());
          }}
        />

        <PeriodNav
          label={periodLabel(scope, period)}
          atLatest={period.to >= today}
          showsToday={periodContains(period, today)}
          onShift={(delta) => setAnchor((a) => shiftPeriod(scope, a, delta))}
          onToday={() => setAnchor(todaySg())}
        />

        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size="lg" />
          </div>
        ) : error ? (
          <p className="py-10 text-center text-sm text-red-600">
            {error instanceof MobileApiError ? error.message : 'Failed to load statement.'}
          </p>
        ) : !data || data.rows.length === 0 ? (
          <EmptyState title={EMPTY_COPY[scope].title} description={EMPTY_COPY[scope].description} />
        ) : (
          <StatementBody data={data} scope={scope} period={period} today={today} />
        )}
      </div>
    </div>
  );
}
