'use client';

import ColumnChart, { type ColumnSeries } from '@/components/charts/ColumnChart';
import { CAT_PALETTE } from '@/components/charts/chart-tokens';
import { toUtcDate, type Period, type Scope } from '../_lib/period';
import { dailyBuckets } from '../_lib/dailyBuckets';
import { SGD_COMPACT, sgd, type StatementRow } from '../_lib/types';

// Slots 0 and 1 of the validated categorical palette; a claim's identity keeps
// its hue across scopes and filters (color follows the entity, never rank).
const CHART_SERIES: ColumnSeries[] = [
  { key: 'trip', label: 'Trip allowance', color: CAT_PALETTE[0] },
  { key: 'major', label: 'Major claims', color: CAT_PALETTE[1] },
];

const WEEKDAY_LABEL = new Intl.DateTimeFormat('en-SG', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });

export default function AllowanceChart({ rows, scope, period }: { rows: StatementRow[]; scope: Scope; period: Period }) {
  const formatLabel = (raw: string) =>
    scope === 'week' ? WEEKDAY_LABEL.format(toUtcDate(raw)) : String(toUtcDate(raw).getUTCDate());
  return (
    <div className="card space-y-1 p-4">
      <p className="crm-caption">Allowance per day</p>
      <ColumnChart
        data={dailyBuckets(rows, period)}
        series={CHART_SERIES}
        stacked
        height={190}
        viewWidth={360}
        valueFormat={sgd}
        axisFormat={(v) => SGD_COMPACT.format(v)}
        formatLabel={formatLabel}
      />
    </div>
  );
}
