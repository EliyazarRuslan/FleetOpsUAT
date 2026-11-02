'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { SkeletonTable } from '@/components/ui/Skeleton';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { CspDiv } from '@/components/security/Csp';


interface MaintenanceItem {
  assetnum: string; gb_regno: string; description: string; status: string;
  score: number;
  factors: { daysSinceService: number; repairFrequency: number; vehicleAge: number; costRatio: number; openWOs: number; };
  recommendation: string;
}

function scoreTone(score: number): StatusTone {
  if (score >= 70) return 'danger';
  if (score >= 50) return 'warning';
  if (score >= 30) return 'warning';
  return 'success';
}

function getScoreBar(score: number) {
  const color = score >= 70 ? 'bg-red-500' : score >= 50 ? 'bg-orange-500' : score >= 30 ? 'bg-yellow-500' : 'bg-green-500';
  return <div className="w-full bg-neutral-200 rounded-full h-2"><CspDiv className={`${color} h-2 rounded-full`} style={{ width: `${Math.min(100, score)}%` }} /></div>;
}

export default function AIMaintenance() {
  const [items, setItems] = useState<MaintenanceItem[] | null>(null);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- isLoading IS read in render: `if (isLoading && items === null) return <SkeletonTable />` first-load gate
  const [isLoading, setIsLoading] = useState(true);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- isError IS read in render: `if (isError) return <EmptyState tone="error" />` error branch
  const [isError, setIsError] = useState(false);

  const load = useCallback(() => {
    setIsLoading(true);
    setIsError(false);
    fetch('/api/ai/maintenance')
      .then(r => {
        if (!r.ok) throw new Error('Failed');
        return r.json();
      })
      .then(d => {
        setItems(Array.isArray(d) ? d : []);
        setIsLoading(false);
      })
      .catch(() => {
        setIsError(true);
        setIsLoading(false);
      });
  }, []);

  // load() is a stable useCallback whose state updates drive the loading lifecycle.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load maintenance scores"
        description="The maintenance service returned an error. Check your connection and try again."
        action={<Button variant="secondary" onClick={load}>Retry</Button>}
      />
    );
  }

  // Skeleton only on first load with no prior data.
  if (isLoading && items === null) return <SkeletonTable rows={10} cols={7} />;

  const list = items ?? [];

  if (list.length === 0) {
    return (
      <EmptyState
        title="No maintenance scores available"
        description="No vehicles currently meet the scoring criteria."
      />
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-neutral-500">Urgency scores (0-100) based on service history, repair frequency, vehicle age, cost ratio, and open work orders.</p>

      <div className="bg-surface-raised rounded-xl border border-neutral-200 overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50">
              <th className="px-4 py-3 text-left text-xs font-semibold text-neutral-500">Vehicle</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-neutral-500">Description</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-neutral-500 w-32">Score</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-neutral-500">Days Since Service</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-neutral-500">Repairs (12mo)</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-neutral-500">Age (yrs)</th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-neutral-500">Recommendation</th>
            </tr>
          </thead>
          <tbody>
            {list.map(item => (
              <tr key={item.assetnum} className="border-b border-neutral-100 hover:bg-neutral-50">
                <td className="px-4 py-3">
                  <Link href={`/fleet/${item.assetnum}`} className="text-[var(--status-info-fg)] hover:underline font-medium">{item.gb_regno || item.assetnum}</Link>
                </td>
                <td className="px-4 py-3 truncate max-w-[200px]">{item.description}</td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <StatusBadge tone={scoreTone(item.score)} size="sm">{item.score}</StatusBadge>
                    {getScoreBar(item.score)}
                  </div>
                </td>
                <td className="px-4 py-3">{item.factors.daysSinceService}</td>
                <td className="px-4 py-3">{item.factors.repairFrequency}</td>
                <td className="px-4 py-3">{item.factors.vehicleAge}</td>
                <td className="px-4 py-3 text-xs">{item.recommendation}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
