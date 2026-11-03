'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { SkeletonBlock } from '@/components/ui/PageSkeleton';
import StatusBadge from '@/components/ui/StatusBadge';
import { fmtCount } from '@/lib/format/number';
import { todaySg } from '@/lib/sgTime';
import type { PayoutReport, RosterAdjustment } from '@/lib/breakdownRoster/types';
import { apiFetch } from '../_lib/api';
import { missingDatesMessage, payoutProjection, type PayoutProjection } from '../_lib/payout.helpers';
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

/** "Projected" label while the month still has rostered days to come. */
function ProjectedNote({ projection }: { projection: PayoutProjection }) {
  if (!projection.projected) return null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-neutral-600" role="note">
      <StatusBadge tone="info" size="sm">Projected</StatusBadge>
      Includes {fmtCount(projection.futureDays, 'rostered day')} not yet worked (today onwards). Amounts are final once the month ends.
    </p>
  );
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
  const [today] = useState(() => todaySg());
  const projection = report ? payoutProjection(report.from, report.to, today) : null;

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
      {projection && <ProjectedNote projection={projection} />}
      {report && <PayoutTable report={report} projected={projection?.projected ?? false} />}
      {report && <AdjustmentsPanel month={month} adjustments={adjustments.data ?? []} crew={crew} canAdjust={canAdjust} />}
      {adding && <AdjustmentDialog month={month} crew={crew} onClose={() => setAdding(false)} />}
    </div>
  );
}
