'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import { ErrorBanner } from '@/app/(dashboard)/settings/_components/skeletons';
import {
  resolveErrorMsg,
  useSummaryDerived,
  type ApiResponse,
  type IncentiveSummary,
} from './incentive-summary/summary.helpers';
import {
  ByTypeChart,
  Leaderboard,
  PeriodSelector,
  SummarySkeleton,
  TotalsStrip,
} from './incentive-summary/SummaryPanels';

/* ------------------------------------------------------------------ *
 * Tab
 * ------------------------------------------------------------------ */

export default function IncentiveSummaryTab() {
  const [periodMonth, setPeriodMonth] = useState('');

  const { data, isLoading, isError, error, refetch } = useQuery<ApiResponse<IncentiveSummary>>({
    queryKey: ['incentive-ledger', 'summary', periodMonth],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (periodMonth) params.set('periodMonth', periodMonth);
      const res = await fetch(`/api/incentive-ledger/summary?${params.toString()}`);
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to load summary');
      }
      return res.json();
    },
  });

  const summary = data?.data;
  const errorMsg = resolveErrorMsg(isError, error, data);
  const { byPerson, byType, totals, topPersonTotal, typeMax, hasData } = useSummaryDerived(summary);

  return (
    <div className="space-y-5">
      <PeriodSelector periodMonth={periodMonth} onChange={setPeriodMonth} />

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={() => refetch()} />}

      {isLoading && !data ? (
        <SummarySkeleton />
      ) : !errorMsg && !hasData ? (
        <EmptyState
          title="No incentive data"
          description="No incentive entries match the selected period."
        />
      ) : !errorMsg && totals ? (
        <>
          <TotalsStrip totals={totals} />

          {/* Bento: leaderboard (wide) + by-type (narrow) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            <Leaderboard byPerson={byPerson} topPersonTotal={topPersonTotal} />
            <ByTypeChart byType={byType} typeMax={typeMax} />
          </div>
        </>
      ) : null}
    </div>
  );
}
