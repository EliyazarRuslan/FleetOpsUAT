'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { SkeletonTable } from '@/components/ui/Skeleton';
import StatusBadge from '@/components/ui/StatusBadge';
import StatStrip from '@/components/ui/stat/StatStrip';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { CspDiv } from '@/components/security/Csp';
import { PLATE_COL, PlateCell, TD, TH, TruncCell } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { type MaintenanceItem, SCORE_BAR_CLASS, asList, fetchAiJson, scoreBandCounts, scoreTone } from './aiInsights';

// Width tiers so the table fits its card from a 1024px viewport (no expanded
// row here, so nothing hides without a stacked copy): below xl the description
// stacks under the plate and the three factors share one "Factors" column.
const XL_COL = 'hidden xl:table-cell';
const BELOW_XL_COL = 'xl:hidden';
const COLUMNS: readonly { label: string; className?: string }[] = [
  { label: 'Vehicle' },
  { label: 'Description', className: XL_COL },
  { label: 'Score' },
  { label: 'Days since service', className: XL_COL },
  { label: 'Repairs (12 mo)', className: XL_COL },
  { label: 'Age (yrs)', className: XL_COL },
  { label: 'Factors', className: BELOW_XL_COL },
  { label: 'Recommendation' },
];
const TEXT_CAP = 'max-w-[10rem] 2xl:max-w-[16rem]';
const FLEET_SERVICING_HREF = '/fleet?tab=overdue-summary';
const LINK_CLASS = 'rounded font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal';

function ScoreCell({ score }: { score: number }) {
  const tone = scoreTone(score);
  return (
    <div className="flex items-center gap-2">
      <StatusBadge tone={tone} size="sm">{score}</StatusBadge>
      <div className="h-1.5 w-16 rounded-full bg-neutral-200" aria-hidden>
        <CspDiv className={cn('h-1.5 rounded-full', SCORE_BAR_CLASS[tone])} style={{ width: `${Math.min(100, Math.max(0, score))}%` }} />
      </div>
    </div>
  );
}

function MaintenanceRow({ item }: { item: MaintenanceItem }) {
  return (
    <tr className="border-b border-neutral-100 hover:bg-neutral-50">
      <td className={cn(TD, PLATE_COL)}>
        <Link
          href={`/fleet/${item.assetnum}`}
          className="rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]"
        >
          <PlateCell plate={item.gb_regno || item.assetnum} />
        </Link>
        <TruncCell text={item.description} className={cn('max-w-[9rem] text-xs text-neutral-500', BELOW_XL_COL)} />
      </td>
      <td className={cn(TD, XL_COL)}><TruncCell text={item.description} className={TEXT_CAP} /></td>
      <td className={TD}><ScoreCell score={item.score} /></td>
      <td className={cn(TD, XL_COL, 'tabular-nums')}>{item.factors.daysSinceService}</td>
      <td className={cn(TD, XL_COL, 'tabular-nums')}>{item.factors.repairFrequency}</td>
      <td className={cn(TD, XL_COL, 'tabular-nums')}>{item.factors.vehicleAge}</td>
      <td className={cn(TD, BELOW_XL_COL, 'whitespace-nowrap text-xs tabular-nums text-neutral-600')}>
        <span className="block">{item.factors.daysSinceService} days since service</span>
        <span className="block">{item.factors.repairFrequency} repairs (12 mo)</span>
        <span className="block">{item.factors.vehicleAge} yrs old</span>
      </td>
      <td className={TD}><TruncCell text={item.recommendation} className={TEXT_CAP} /></td>
    </tr>
  );
}

function MaintenanceStats({ list }: { list: MaintenanceItem[] }) {
  const c = scoreBandCounts(list);
  return (
    <StatStrip
      items={[
        { label: 'Vehicles scored', value: c.total },
        { label: 'Urgent (70+)', value: c.urgent, tone: 'danger' },
        { label: 'Watch (30–69)', value: c.watch, tone: 'warning' },
      ]}
    />
  );
}

export default function AIMaintenance() {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['ai', 'maintenance'],
    queryFn: () => fetchAiJson<unknown>('/api/ai/maintenance'),
  });

  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load maintenance scores"
        description="Maximo work-order data couldn't be reached, so no vehicles were scored. This is not the same as no vehicles needing service: the Fleet servicing list uses FleetOps data and still works."
        action={<div className="flex flex-wrap justify-center gap-2"><Button variant="command" onClick={() => void refetch()}>Retry</Button><Link href={FLEET_SERVICING_HREF} className={LINK_CLASS}>Open Fleet servicing list</Link></div>}
      />
    );
  }
  if (isPending) return <SkeletonTable rows={10} cols={7} />;

  const list = asList<MaintenanceItem>(data);
  if (list.length === 0) {
    return <EmptyState title="No maintenance scores available" description="Maximo returned no eligible fleet assets to score." />;
  }

  return (
    <div className="space-y-4">
      <MaintenanceStats list={list} />
      <p className="text-sm text-neutral-500">
        Urgency scores (0–100) from Maximo work orders for the 50 assets with the highest lifetime cost: service history,
        repair frequency, vehicle age, cost ratio and open work orders. Servicing due and overdue counts come from FleetOps
        data instead — see the <Link href={FLEET_SERVICING_HREF} className={LINK_CLASS}>Fleet servicing list</Link>.
      </p>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50">
              {COLUMNS.map((c) => (
                <th key={c.label} scope="col" className={cn(TH, c.className)}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((item) => (
              <MaintenanceRow key={item.assetnum} item={item} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
