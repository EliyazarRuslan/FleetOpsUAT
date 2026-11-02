'use client';

import { useState, useEffect, useCallback } from 'react';
import { SkeletonTable } from '@/components/ui/Skeleton';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';

interface Anomaly { type: string; entity: string; severity: string; description: string; value: number; }

const SEVERITY_TONE: Record<string, StatusTone> = {
  CRITICAL: 'danger',
  HIGH: 'warning',
  MEDIUM: 'warning',
  LOW: 'info',
};

const SEVERITY_COLOR: Record<string, string> = {
  CRITICAL: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] border-[var(--status-danger-border)]',
  HIGH: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--status-warning-border)]',
  MEDIUM: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--status-warning-border)]',
  LOW: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)] border-[var(--status-info-border)]',
};

const TYPE_ICON: Record<string, string> = {
  COST_SPIKE: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  REPAIR_FREQUENCY: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0',
  LONG_IDLE: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
};

export default function AIAnomalies() {
  const [anomalies, setAnomalies] = useState<Anomaly[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- isError IS read in render: `if (isError) return <EmptyState tone="error" />` error branch
  const [isError, setIsError] = useState(false);
  const [typeFilter, setTypeFilter] = useState('');

  const load = useCallback(() => {
    setIsLoading(true);
    setIsError(false);
    fetch('/api/ai/anomalies')
      .then(r => {
        if (!r.ok) throw new Error('Failed');
        return r.json();
      })
      .then(d => {
        setAnomalies(Array.isArray(d) ? d : []);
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
        title="Couldn't load anomalies"
        description="The anomalies service returned an error. Check your connection and try again."
        action={<Button variant="secondary" onClick={load}>Retry</Button>}
      />
    );
  }

  // Skeleton only on first load with no prior data
  if (isLoading && anomalies === null) return <SkeletonTable rows={8} cols={4} />;

  const list = anomalies ?? [];
  const filtered = typeFilter ? list.filter(a => a.type === typeFilter) : list;
  const types = [...new Set(list.map(a => a.type))];
  // While first-loading we render '—' instead of '0' for the count.
  const countLabel = isLoading && anomalies === null ? '—' : `${list.length}`;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-neutral-500">{countLabel} anomalies detected</p>
        <select aria-label="Filter anomalies by type" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}
          className="px-3 py-1.5 text-sm bg-surface-raised border border-neutral-200 rounded-lg">
          <option value="">All Types</option>
          {types.map(t => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={list.length === 0 ? 'No anomalies detected' : 'No anomalies match this filter'}
          description={list.length === 0 ? 'Your fleet is operating within expected ranges.' : 'Try clearing the type filter.'}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((a) => (
            <div
              key={`${a.type}-${a.entity}-${a.value}`}
              className={`bg-surface-raised rounded-xl border p-4 ${SEVERITY_COLOR[a.severity] || 'border-neutral-200'}`}
            >
              <div className="flex items-start gap-3">
                <svg className="size-5 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={TYPE_ICON[a.type] || 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z'} />
                </svg>
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-medium text-sm">{a.entity}</span>
                    <StatusBadge tone={SEVERITY_TONE[a.severity] ?? 'neutral'} size="sm">
                      {a.severity}
                    </StatusBadge>
                    <span className="text-xs text-neutral-400">{a.type.replace(/_/g, ' ')}</span>
                  </div>
                  <p className="text-sm text-neutral-600">{a.description}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
