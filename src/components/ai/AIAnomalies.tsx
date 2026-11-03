'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SkeletonTable } from '@/components/ui/Skeleton';
import StatusBadge from '@/components/ui/StatusBadge';
import StatStrip from '@/components/ui/stat/StatStrip';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { fmtCount, fmtInt } from '@/lib/format/number';
import { statusLabel } from '@/lib/status/statusTone';
import { type Anomaly, anomalyTypes, asList, fetchAiJson, severityCounts } from './aiInsights';

function AnomalyStats({ list }: { list: Anomaly[] }) {
  const c = severityCounts(list);
  return (
    <StatStrip
      items={[
        { label: 'Anomalies', value: c.total },
        { label: 'Critical', value: c.critical, tone: 'danger' },
        { label: 'High', value: c.high, tone: 'warning' },
        { label: 'Medium', value: c.medium },
      ]}
    />
  );
}

function AnomalyCard({ anomaly }: { anomaly: Anomaly }) {
  return (
    <li className="card px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium tabular-nums text-charcoal">{anomaly.entity}</span>
        <StatusBadge status={anomaly.severity} size="sm" />
        <span className="text-xs text-neutral-500">{statusLabel(anomaly.type)}</span>
      </div>
      <p className="mt-1 text-sm text-neutral-600">{anomaly.description}</p>
    </li>
  );
}

/** Hidden when every anomaly has the same type (the filter would do nothing). */
function TypeFilter({ list, value, onChange }: { list: Anomaly[]; value: string; onChange: (v: string) => void }) {
  const options = [
    { value: '', label: 'All types' },
    ...anomalyTypes(list).map((t) => ({ value: t, label: statusLabel(t), count: list.filter((a) => a.type === t).length })),
  ];
  return (
    <Select
      aria-label="Filter anomalies by type"
      value={value}
      options={options}
      onChange={(e) => onChange(e.target.value)}
      hideWhenFewerThan={2}
      className="w-56"
    />
  );
}

export default function AIAnomalies() {
  const [typeFilter, setTypeFilter] = useState('');
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['ai', 'anomalies'],
    queryFn: () => fetchAiJson<unknown>('/api/ai/anomalies'),
  });

  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load anomalies"
        description="The anomalies service returned an error. Check your connection and try again."
        action={<Button variant="command" onClick={() => void refetch()}>Retry</Button>}
      />
    );
  }
  if (isPending) return <SkeletonTable rows={8} cols={4} />;

  const list = asList<Anomaly>(data);
  const filtered = typeFilter ? list.filter((a) => a.type === typeFilter) : list;

  return (
    <div className="space-y-4">
      <AnomalyStats list={list} />
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-neutral-500">{typeFilter ? `${fmtInt(filtered.length)} of ${fmtCount(list.length, 'anomaly', 'anomalies')}` : fmtCount(list.length, 'anomaly', 'anomalies')}</p>
        <TypeFilter list={list} value={typeFilter} onChange={setTypeFilter} />
      </div>
      {filtered.length === 0 ? (
        <EmptyState
          compact
          title={list.length === 0 ? 'No anomalies detected' : 'No anomalies match this filter'}
          description={list.length === 0 ? 'Your fleet is operating within expected ranges.' : 'Try clearing the type filter.'}
        />
      ) : (
        <ul className="space-y-2">
          {filtered.map((a) => (
            <AnomalyCard key={`${a.type}-${a.entity}-${a.value}`} anomaly={a} />
          ))}
        </ul>
      )}
    </div>
  );
}
