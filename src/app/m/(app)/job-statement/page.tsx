'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { listState } from '@/lib/mobile/listState';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { statementSummary } from './_lib/summary';
import { periodContains, periodFor, periodLabel, shiftPeriod, todaySg, type Scope } from './_lib/period';
import type { Statement } from './_lib/types';
import { PeriodNav, ScopeTabs } from './_components/StatementControls';
import AllowanceChart from './_components/AllowanceChart';
import StatementSummaryCard from './_components/StatementSummaryCard';
import StatementDayList from './_components/StatementDayList';

const EMPTY_COPY: Record<Scope, { title: string; description: string }> = {
  month: {
    title: 'No claimed jobs this month',
    description: 'When you submit a job with a trip allowance or major job claim, it appears here automatically.',
  },
  week: {
    title: 'No claimed jobs this week',
    description: 'Jobs you complete this week appear here, under the day you did them.',
  },
  day: {
    title: 'No claimed jobs on this day',
    description: 'Jobs you complete on this day appear here as soon as they are submitted.',
  },
};

function StatementBody({ data, scope, period, today, label }: { data: Statement; scope: Scope; period: ReturnType<typeof periodFor>; today: string; label: string }) {
  return (
    <>
      <StatementSummaryCard summary={statementSummary(data)} periodLabel={label} />

      {/* Incentive performance — one bar per day; a single-day view has
          nothing to compare, so the chart only rides month/week. */}
      {scope !== 'day' && <AllowanceChart rows={data.rows} scope={scope} period={period} />}

      <StatementDayList rows={data.rows} today={today} grouped={scope !== 'day'} />
    </>
  );
}

interface ResultProps {
  query: { data?: Statement; isLoading: boolean; isError: boolean; error: unknown; dataUpdatedAt: number; refetch: () => unknown };
  online: boolean;
  scope: Scope;
  period: ReturnType<typeof periodFor>;
  today: string;
  label: string;
}

/** Loading / honest error-offline-empty states / the statement itself. */
function StatementResult({ query, online, scope, period, today, label }: ResultProps) {
  const rows = query.data?.rows.length ?? 0;
  const state = listState({ isLoading: query.isLoading, isError: query.isError, online, count: rows });
  if (state === 'loading') {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }
  if (state === 'list' && query.data) {
    return <StatementBody data={query.data} scope={scope} period={period} today={today} label={label} />;
  }
  const copy =
    state === 'error'
      ? { title: "Couldn't load your statement", description: query.error instanceof MobileApiError ? query.error.message : 'Check your signal and try again.' }
      : state === 'offline-empty'
        ? { title: "You're offline", description: 'Your statement can be checked once you are back online.' }
        : EMPTY_COPY[scope];
  return (
    <MobileEmptyState
      tone={state === 'error' ? 'error' : 'neutral'}
      title={copy.title}
      description={copy.description}
      checkedAt={query.dataUpdatedAt || null}
      action={
        <Button variant="command" size="lg" className="text-mobile-body" onClick={() => void query.refetch()}>
          {state === 'error' ? 'Try again' : 'Refresh'}
        </Button>
      }
    />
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

  const { online } = useOfflineQueue();
  const query = useQuery<Statement>({
    queryKey: ['mobile-job-statement', period.from, period.to],
    queryFn: () => mobileApi.get<Statement>(`/api/mobile/job-statement?from=${period.from}&to=${period.to}`),
    // A crew member opens this right after finishing a job — always re-read
    // on open instead of serving a cached period from before the submit.
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const label = periodLabel(scope, period);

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
          label={label}
          atLatest={period.to >= today}
          showsToday={periodContains(period, today)}
          onShift={(delta) => setAnchor((a) => shiftPeriod(scope, a, delta))}
          onToday={() => setAnchor(todaySg())}
        />

        <StatementResult query={query} online={online} scope={scope} period={period} today={today} label={label} />
      </div>
    </div>
  );
}
