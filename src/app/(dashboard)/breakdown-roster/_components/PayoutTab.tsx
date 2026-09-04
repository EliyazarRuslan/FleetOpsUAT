'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { SkeletonBlock } from '@/components/ui/PageSkeleton';
import type { PayoutReport, RosterAdjustment } from '@/lib/breakdownRoster/types';
import { apiFetch } from '../_lib/api';
import { missingDatesMessage } from '../_lib/payout.helpers';
import { QK_ADJUSTMENTS, QK_PAYOUT } from '../_lib/rosterTypes';
import { useCrew } from '../_lib/useRosterMonth';
import AdjustmentDialog from './AdjustmentDialog';
import AdjustmentsPanel from './AdjustmentsPanel';
import PayoutTable from './PayoutTable';
import PayoutToolbar from './PayoutToolbar';

interface Props {
  month: string;
  onMonthChange: (month: string) => void;
  canAdjust: boolean;
  canExport: boolean;
}

export default function PayoutTab({ month, onMonthChange, canAdjust, canExport }: Props) {
  const crew = useCrew();
  const [adding, setAdding] = useState(false);

  const payout = useQuery<PayoutReport>({
    queryKey: [QK_PAYOUT, month],
    queryFn: () => apiFetch<PayoutReport>(`/api/breakdown-roster/payout?month=${month}`),
  });
  const adjustments = useQuery<RosterAdjustment[]>({
    queryKey: [QK_ADJUSTMENTS, month],
    queryFn: () => apiFetch<RosterAdjustment[]>(`/api/breakdown-roster/adjustments?month=${month}`),
  });

  const report = payout.data;

  return (
    <div className="space-y-4">
      <PayoutToolbar month={month} onMonthChange={onMonthChange} canAdjust={canAdjust} canExport={canExport} onAddAdjustment={() => setAdding(true)} />
      {payout.isError && (
        <EmptyState tone="error" title="Couldn't compute the payout" action={<Button variant="command" size="sm" onClick={() => payout.refetch()}>Retry</Button>} />
      )}
      {!payout.isError && !report && <SkeletonBlock className="h-72" />}
      {report && report.missingDates.length > 0 && (
        <ErrorInlineAlert tone="warning" message={`${missingDatesMessage(report.missingDates)}. Those dates are not paid — fill them on the Roster tab.`} />
      )}
      {report && <PayoutTable report={report} />}
      {report && <AdjustmentsPanel month={month} adjustments={adjustments.data ?? []} crew={crew} canAdjust={canAdjust} />}
      {adding && <AdjustmentDialog month={month} crew={crew} onClose={() => setAdding(false)} />}
    </div>
  );
}
